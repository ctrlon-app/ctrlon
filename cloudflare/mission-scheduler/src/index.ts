import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";

interface Env {
  CTRLON_WORKER_URL: string;
  CTRLON_WORKER_SECRET: string;
}

type MissionQueueParams = { source: "scheduled" };
type WorkerResult =
  | { status: "idle" }
  | { status: "processed"; jobId: string; missionId: string; outcome: "completed" | "requeued" | "failed" };

const MAX_STAGES_PER_RUN = 25;
const STEP_TIMEOUT = "70 seconds";

export class MissionQueueWorkflow extends WorkflowEntrypoint<Env, MissionQueueParams> {
  async run(_event: WorkflowEvent<MissionQueueParams>, step: WorkflowStep) {
    let processed = 0;

    for (let index = 0; index < MAX_STAGES_PER_RUN; index += 1) {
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
              authorization: "Bearer " + this.env.CTRLON_WORKER_SECRET,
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
      if (index < MAX_STAGES_PER_RUN - 1) await step.sleep("queue cooldown " + (index + 1), "5 seconds");
    }

    return { status: "batch_limit_reached", processed };
  }
}

export default {
  async fetch(): Promise<Response> {
    return new Response("Not found", { status: 404 });
  },
};