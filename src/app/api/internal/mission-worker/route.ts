import { randomUUID, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";

export const maxDuration = 60;

function hasValidWorkerSecret(request: Request): boolean {
  const expected = process.env.CTRLON_WORKER_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

type ClaimedJob = {
  id: string;
  mission_id: string;
  lease_token: string;
  attempt_count: number;
};

export async function POST(request: Request) {
  if (!hasValidWorkerSecret(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = supabaseAdmin();
  const workerId = `vercel-${randomUUID()}`;
  const { data, error } = await supabase.rpc("claim_next_mission_job", { p_worker_id: workerId });
  if (error) {
    return NextResponse.json({ error: "Job claim failed", code: "job_claim_failed" }, { status: 503 });
  }
  const job = data as ClaimedJob | null;
  if (!job?.id || !job.mission_id || !job.lease_token) {
    return new NextResponse(null, { status: 204 });
  }

  after(async () => {
    const origin = new URL(request.url).origin;
    const executeUrl = new URL(`/api/missions/${job.mission_id}/execute`, origin);
    try {
      const response = await fetch(executeUrl, {
        method: "POST",
        headers: {
          authorization: request.headers.get("authorization") ?? "",
          "content-type": "application/json",
        },
        body: JSON.stringify({ jobId: job.id, leaseToken: job.lease_token }),
        signal: AbortSignal.timeout(52_000),
        cache: "no-store",
      });

      if (response.ok) {
        const { error: ackError } = await supabase.rpc("acknowledge_mission_job", {
          p_job_id: job.id,
          p_lease_token: job.lease_token,
        });
        if (ackError) {
          // The lease will expire and the durable queue will recover the job.
          console.error("mission_worker_ack_failed", { jobId: job.id });
        }
        return;
      }

      let body: { code?: string; retryable?: boolean } = {};
      try { body = await response.json() as { code?: string; retryable?: boolean }; } catch { /* use safe defaults */ }
      await supabase.rpc("fail_mission_job", {
        p_job_id: job.id,
        p_lease_token: job.lease_token,
        p_error_code: body.code ?? `executor_http_${response.status}`,
        p_retryable: body.retryable ?? (response.status >= 500 || response.status === 429 || response.status === 409),
      });
    } catch {
      await supabase.rpc("fail_mission_job", {
        p_job_id: job.id,
        p_lease_token: job.lease_token,
        p_error_code: "executor_transport_failed",
        p_retryable: true,
      });
    }
  });

  return NextResponse.json({ status: "accepted", jobId: job.id }, { status: 202 });
}
