# CTRLON Mission Orchestrator

Cloudflare Workflows owns durable orchestration. A scheduled Workflow starts every thirty minutes, processes up to 25 bounded mission stages, and exits when the Supabase-backed queue is empty. Workflow state, retries and execution history are persisted by Cloudflare. The browser is not involved in execution.

Supabase remains the source of truth for users, missions, mission steps, queue ownership, leases, checkpoints and audit events. Vercel currently executes one bounded stage through a protected server-side endpoint. Cloudflare owns the durable lifecycle and scheduling; it does not duplicate mission data.

## Runtime configuration

- `CTRLON_WORKER_URL` is a non-secret URL in `wrangler.jsonc`.
- `CTRLON_SCHEDULER_URL` in Vercel Production points to the Worker's `workers.dev` URL. The queue API uses it to trigger a Workflow immediately after the job is committed.
- `CTRLON_WORKER_SECRET` is a Worker secret. The same high-entropy value must exist in Vercel Production as `CTRLON_WORKER_SECRET`.
- Vercel uses its existing server-only `SUPABASE_SERVICE_ROLE_KEY`. It is not copied to Cloudflare.
- Do not put secret values in source, Wrangler vars, logs, or chat.

Generate a secret locally, for example:

```bash
openssl rand -base64 48
```

Set the Worker secret through the secure Wrangler prompt:

```bash
npx wrangler secret put CTRLON_WORKER_SECRET --config wrangler.jsonc
```

Set the matching value in Vercel Production through its secure environment-variable UI. Never send the value through chat or commit it.

## Free-plan operating envelope

Mission enqueue triggers a Workflow immediately. A separate 30-minute schedule is only a recovery sweep for missed triggers; each scheduled instance performs one queue claim. Event-triggered instances process up to 25 stages. The fallback uses 48 steps/day, leaving most of the 3,000-step Free allowance for actual mission work. Cloudflare Workers Free currently includes 3,000 Workflow steps/day, 100 concurrent instances/account, 1,024 steps/instance, 10 ms active CPU per invocation, 100,000 Workflow executions/day and three-day completed-state retention. The 3,000-step daily allowance is the practical initial ceiling to monitor. A run that reaches the 25-stage batch limit is picked up by a later scheduled instance.

Workflow steps perform network I/O to Vercel; active CPU in this Worker is intentionally minimal. Vercel remains bounded by its 60-second route duration. If the Cloudflare 10 ms CPU budget proves insufficient in real invocation telemetry, do not silently upgrade; measure and redesign the orchestration step first.

## Deploy sequence

1. Apply and validate the additive Supabase migration in an isolated PostgreSQL test environment.
2. Deploy the Vercel application with the protected synchronous worker endpoint and matching Production secret.
3. Activate the account's `workers.dev` subdomain, deploy this Workflow Worker, and configure `CTRLON_WORKER_SECRET`.
4. Add `CTRLON_SCHEDULER_URL` to Vercel Production using the deployed Worker URL.
5. Verify immediate Workflow instances, scheduled recovery sweeps, worker calls, queue claims, checkpoint persistence, retries and completion while the browser is closed.
6. Only then enable queue-backed mission starts in Production.

Do not deploy the Workflow before the Vercel endpoint and database migration are ready. The current repository feature branch is not production-enabled.

## Inspect

Use the Cloudflare dashboard Workers & Pages > Workflows view, or Wrangler Workflow instance commands, to inspect executions and step retries. Correlate Cloudflare Workflow logs with Vercel logs using the returned job and mission IDs. Never log the secret or raw provider responses.