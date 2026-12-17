import { randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";

export const maxDuration = 60;

function hasValidWorkerSecret(request: Request): boolean {
  const expected = process.env.CTRLON_WORKER_SECRET;
  const supplied = request.headers.get("x-ctrlon-worker-secret") ?? request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

type ClaimedJob = { id: string; mission_id: string; lease_token: string; attempt_count: number };
type ExecutorError = { code?: string; retryable?: boolean };
type ExecutorSuccess = { status?: string; retryable?: boolean };

export async function POST(request: Request) {
  if (!hasValidWorkerSecret(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const supabase = supabaseAdmin();
  const workerId = "cloudflare-workflow-" + randomUUID();
  const { data, error } = await supabase.rpc("claim_next_mission_job", { p_worker_id: workerId });
  if (error) return NextResponse.json({ error: "Job claim failed", code: "job_claim_failed" }, { status: 503 });

  const job = data as ClaimedJob | null;
  if (!job?.id || !job.mission_id || !job.lease_token) return new NextResponse(null, { status: 204 });

  let response: Response;
  try {
    const executeUrl = new URL("/api/missions/" + job.mission_id + "/execute", new URL(request.url).origin);
    response = await fetch(executeUrl, {
      method: "POST",
      headers: {
        "x-ctrlon-worker-secret": request.headers.get("x-ctrlon-worker-secret") ?? "",
        "content-type": "application/json",
      },
      body: JSON.stringify({ jobId: job.id, leaseToken: job.lease_token }),
      signal: AbortSignal.timeout(52_000),
      cache: "no-store",
    });
  } catch {
    const { data: failed, error: failError } = await supabase.rpc("fail_mission_job", {
      p_job_id: job.id,
      p_lease_token: job.lease_token,
      p_error_code: "executor_transport_failed",
      p_retryable: true,
    });
    if (failError || !failed) return NextResponse.json({ error: "Job recovery could not be persisted", code: "job_recovery_failed" }, { status: 503 });
    const retryAt = failed.available_at ? new Date(failed.available_at).getTime() : Date.now();
    return NextResponse.json({
      status: "processed",
      jobId: job.id,
      missionId: job.mission_id,
      outcome: failed.status === "failed" ? "failed" : "requeued",
      retryAfterSeconds: failed.status === "queued" ? Math.max(1, Math.ceil((retryAt - Date.now()) / 1000)) : undefined,
    });
  }

  if (response.ok) {
    let result: ExecutorSuccess = {};
    try { result = await response.json() as ExecutorSuccess; } catch { /* malformed success response is handled below */ }

    if (result.status !== "completed" && result.status !== "step_completed" && result.status !== "research_completed") {
      const { data: failed, error: failError } = await supabase.rpc("fail_mission_job", {
        p_job_id: job.id,
        p_lease_token: job.lease_token,
        p_error_code: "executor_invalid_success_response",
        p_retryable: true,
      });
      if (failError || !failed) return NextResponse.json({ error: "Job failure state could not be persisted", code: "job_failure_persist_failed" }, { status: 503 });
      const retryAt = failed.available_at ? new Date(failed.available_at).getTime() : Date.now();
      return NextResponse.json({
        status: "processed",
        jobId: job.id,
        missionId: job.mission_id,
        outcome: failed.status === "failed" ? "failed" : "requeued",
        retryAfterSeconds: failed.status === "queued" ? Math.max(1, Math.ceil((retryAt - Date.now()) / 1000)) : undefined,
      });
    }

    const { data: acknowledged, error: ackError } = await supabase.rpc("acknowledge_mission_job", {
      p_job_id: job.id,
      p_lease_token: job.lease_token,
    });
    if (ackError || !acknowledged) return NextResponse.json({ error: "Job acknowledgement failed", code: "job_ack_failed" }, { status: 503 });

    const nextAvailableAt = acknowledged.available_at ? new Date(acknowledged.available_at).getTime() : Date.now();
    return NextResponse.json({
      status: "processed",
      jobId: job.id,
      missionId: job.mission_id,
      outcome: result.status === "completed" ? "completed" : "requeued",
      retryAfterSeconds: result.status === "completed" ? undefined : Math.max(1, Math.ceil((nextAvailableAt - Date.now()) / 1000)),
    });
  }

  let body: ExecutorError = {};
  try { body = await response.json() as ExecutorError; } catch { /* safe defaults below */ }
  const retryable = body.retryable ?? (response.status >= 500 || response.status === 429 || response.status === 409);
  const transientProviderFailure = [
    "empty_model_response",
    "invalid_model_response",
    "model_refusal",
    "tool_call_without_text",
    "reasoning_without_text",
    "completion_truncated",
  ].includes(body.code ?? "");
  const retryable = body.retryable ?? (response.status >= 500 || response.status === 429 || response.status === 409);
  const { data: failed, error: failError } = await supabase.rpc("fail_mission_job", {
    p_job_id: job.id,
    p_lease_token: job.lease_token,
    p_error_code: body.code ?? "executor_http_" + response.status,
    p_retryable: retryable,
  });
  if (failError || !failed) return NextResponse.json({ error: "Job failure state could not be persisted", code: "job_failure_persist_failed" }, { status: 503 });
  const retryAt = failed.available_at ? new Date(failed.available_at).getTime() : Date.now();
  const retryAfterSeconds = Math.max(1, Math.ceil((retryAt - Date.now()) / 1000));
  return NextResponse.json({
    status: "processed",
    jobId: job.id,
    missionId: job.mission_id,
    outcome: failed.status === "failed" ? "failed" : "requeued",
    retryAfterSeconds: failed.status === "queued" ? retryAfterSeconds : undefined,
  });
}