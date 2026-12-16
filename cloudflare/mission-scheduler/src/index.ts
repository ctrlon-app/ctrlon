interface Env {
  CTRLON_WORKER_URL: string;
  CTRLON_WORKER_SECRET: string;
}

async function triggerMissionWorker(env: Env): Promise<void> {
  const response = await fetch(env.CTRLON_WORKER_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.CTRLON_WORKER_SECRET}`,
      "content-type": "application/json",
    },
    body: "{}",
    signal: AbortSignal.timeout(15_000),
  });

  if (response.status !== 202 && response.status !== 204) {
    // Do not log response bodies or credentials.
    console.error("CTRLON mission worker trigger failed", { status: response.status });
    throw new Error(`CTRLON worker returned HTTP ${response.status}`);
  }
}

type CronController = { scheduledTime: number; cron: string };
type WorkerContext = { waitUntil(promise: Promise<unknown>): void };

export default {
  async scheduled(
    _controller: CronController,
    env: Env,
    context: WorkerContext,
  ): Promise<void> {
    context.waitUntil(triggerMissionWorker(env));
  },

  async fetch(): Promise<Response> {
    return new Response("CTRLON mission scheduler is active.", { status: 200 });
  },
};
