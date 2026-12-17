import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";

type MissionQueueParams = { source: "enqueue" };
interface Env {
  CTRLON_WORKER_URL: string;
  CTRLON_WORKER_SECRET: string;
  MISSION_QUEUE: Workflow<MissionQueueParams>;
}
type WorkerResult =
  | { status: "idle" }
  | { status: "processed"; jobId: string; missionId: string; outcome: "completed" | "requeued" | "failed"; retryAfterSeconds?: number };

const MAX_STAGES_PER_RUN = 25;
const MAX_RETRY_WAIT_SECONDS = 900;
const STEP_TIMEOUT = "70 seconds";
const MAX_RETRY_WAIT_SECONDS = 900;

async function hasValidSecret(request: Request, expected: string): Promise<boolean> {
  if (!expected) return false;
  const supplied = request.headers.get("x-ctrlon-worker-secret") ?? request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!supplied || supplied.length !== expected.length) return false;
  const encoder = new TextEncoder();
  const [expectedHash, suppliedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
    crypto.subtle.digest("SHA-256", encoder.encode(supplied)),
  ]);
  const a = new Uint8Array(expectedHash);
  const b = new Uint8Array(suppliedHash);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

export class MissionQueueWorkflow extends WorkflowEntrypoint<Env, MissionQueueParams> {
  async run(event: WorkflowEvent<MissionQueueParams>, step: WorkflowStep) {
    let processed = 0;
    const maxStages = event.schedule ? 1 : MAX_STAGES_PER_RUN;

    for (let index = 0; index < maxStages; index += 1) {
      const result = await step.do(
        "process queue stage " + (index + 1),
        {
          retries: { limit: 2, delay: "10 seconds", backoff: "exponential" },
          timeout: STEP_TIMEOUT,
        },
        async (): Promise<WorkerResult> => {
          const response = await fetch(this.env.CTRLON_WORKER_URL, {
            method: "POST",
            headers: {
              "x-ctrlon-worker-secret": this.env.CTRLON_WORKER_SECRET,
              "content-type": "application/json",
            },
            body: "{}",
            signal: AbortSignal.timeout(65_000),
          });

          if (response.status === 204) return { status: "idle" };
          if (!response.ok) throw new Error("Mission worker returned HTTP " + response.status);
          const body = await response.json() as WorkerResult;
          if (body.status !== "processed" || !body.jobId || !body.missionId) {
            throw new Error("Mission worker returned an invalid response");
          }
          return body;
        },
      );

      if (result.status === "idle") return { status: "idle", processed };
      processed += 1;
      if (result.outcome === "requeued" && (result.retryAfterSeconds ?? 30) > 1) {
        const delay = Math.max(1, Math.min(MAX_RETRY_WAIT_SECONDS, result.retryAfterSeconds ?? 30));
        await step.sleep("wait for persisted retry " + (index + 1), delay + " seconds");
      }
      if (result.outcome === "failed") return { status: "job_failed", processed };
    }

    return { status: "batch_limit_reached", processed };
  }
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      const response = await fetch(env.CTRLON_WORKER_URL, {
        method: "POST",
        headers: {
          "x-ctrlon-worker-secret": env.CTRLON_WORKER_SECRET,
          "content-type": "application/json",
        },
        body: "{}",
        signal: AbortSignal.timeout(65_000),
      });
      if (!response.ok && response.status !== 204) {
        throw new Error("Mission recovery worker returned HTTP " + response.status);
      }
    })());
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (!await hasValidSecret(request, env.CTRLON_WORKER_SECRET)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    let payload: { jobId?: string };
    try { payload = await request.json() as { jobId?: string }; }
    catch { return Response.json({ error: "Invalid request" }, { status: 400 }); }
    if (!payload.jobId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.jobId)) {
      return Response.json({ error: "Invalid job ID" }, { status: 400 });
    }

    const instanceId = "mission-" + payload.jobId;
    try {
      const instance = await env.MISSION_QUEUE.create({
        id: instanceId,
        params: { source: "enqueue" },
      });
      return Response.json({ status: "scheduled", instanceId: instance.id }, { status: 202 });
    } catch (error) {
      if (error instanceof Error && error.message.includes("(instance.already_exists)")) {
        return Response.json({ status: "already_scheduled", instanceId }, { status: 202 });
      }
      return Response.json({ error: "Workflow could not be scheduled" }, { status: 503 });
    }
  },
} satisfies ExportedHandler<Env>;