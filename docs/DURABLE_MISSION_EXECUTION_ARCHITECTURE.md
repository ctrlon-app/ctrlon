# Durable Mission Execution Architecture

Status: Architecture decision record; implementation in progress, not enabled in production.
Baseline: main at b2db6fcda33ad59e185e4435d088733381a66eb9.
Date: 2026-12-16.

## Decision

Use Supabase Postgres as the durable source of truth for mission jobs, ownership, leases, retries, checkpoints and events. Cloudflare Workflows owns durable orchestration. The authenticated queue API triggers an instance immediately after the enqueue transaction commits; a 30-minute scheduled sweep recovers missed triggers. Each Workflow instance calls a protected Vercel worker endpoint, which claims one eligible job atomically, executes one bounded mission stage, persists its checkpoint and acknowledges or reschedules the job.

The browser starts and observes work. Pause/cancel are not implemented in this slice. The browser is not the execution engine. Closing it must not stop a queued mission.

Cloudflare Workflows are preferred over Supabase Cron for this project because the Cloudflare account is connected, the scheduler does not depend on Supabase extension installation or pg_net, and Workflows provide durable orchestration and retry history. Workflow steps perform only authenticated HTTP requests; provider work remains in Vercel.

## Observed infrastructure

- Cloudflare account authentication is verified.
- ctrlon.app is an active Cloudflare zone with Cloudflare nameservers.
- Cloudflare Worker `ctrlon-mission-orchestrator` is deployed on the `ctrlonapp.workers.dev` subdomain. Workflow `ctrlon-mission-queue` exists in the EU jurisdiction, with concurrency 1 and a 25-step cap. Its protected endpoint is enabled; no shared secret is configured yet and no recurring schedule is active.
- Cloudflare account currently uses the Free website plan. Current Workers documentation lists a Workers Free tier with 100,000 requests/day, 100 Workers/account and 5 Cron Triggers/account. A one-minute trigger would use 1,440 scheduled invocations/day and the Worker performs one outbound request. This appears to fit documented free quotas, but account-specific Workers activation and dashboard eligibility remain unverified until a non-production deployment is tested.
- Workers Free Workflows include 10 ms active CPU per invocation, 3,000 steps/day, 100 concurrent instances/account, 1,024 steps/instance, 100,000 Workflow executions/day and 1 GB-month of persisted state. Completed instance state defaults to three-day retention on Workers Free. The Workflow performs only lightweight orchestration and network I/O. Cloudflare's published Workflow pricing includes step and storage charges from August 10, 2026; the Free allowance is finite, not an unlimited guarantee.
- Supabase organization plan: Free.
- Supabase pg_cron, pg_net and pgmq were available in the extension catalogue but not installed at inspection.
- Supabase Vault and pgcrypto are installed.
- No Supabase Edge Functions were deployed at inspection.
- Existing mission state lives in missions, mission_steps and mission_events. workflow_runs is a separate workflow feature and is not the mission queue.
- Current executor is a bounded HTTP endpoint called repeatedly by the Mission Studio client. It resumes after reload but does not continue after the browser is closed.
- Vercel Production has `CTRLON_SCHEDULER_URL` configured. `CTRLON_WORKER_SECRET` is still missing on both Vercel and Cloudflare. The service-role key remains Production-only.

Cloudflare Workflows are the durable orchestration engine. An enqueue request creates a deterministic Workflow instance immediately, with a concurrency limit of one. Event-triggered instances process up to 25 bounded stages and exit when the queue is empty. A 30-minute schedule is a recovery sweep and performs one claim per instance, consuming 48 steps/day. Supabase remains the business-state source of truth; Cloudflare Workflow state stores orchestration progress and retry history.

## Topology

```text
Mission Studio -- authenticated start/status --> Next.js API
     |            (pause/cancel are follow-up work, not implemented in this slice)
     |                                                        |
     |                                                        v
     |                                              Supabase Postgres
     |                                              missions / steps / events
     |                                              mission_jobs + RPCs
     |                                                        ^
     |                                                        |
     |                                              Vercel worker endpoint
     |                                              worker-secret authenticated
     |                                              service-role Supabase client
     |                                              claim -> one stage -> checkpoint
     |                                              acknowledge / retry / backoff
     |                                                        ^
     |                                                        |
     +-- status-only polling                       Cloudflare Cron Worker
                                                  every minute (initial target)
                                                  sends authenticated POST
```

The scheduler is independent of the browser and user session. The worker never accepts an arbitrary mission ID from an unauthenticated caller; it claims eligible work from the database.

## Durable job table

Add public.mission_jobs with:
- id UUID primary key; mission_id UUID FK; user_id UUID copied from mission.
- status: queued, running, paused, completed, failed, cancelled.
- available_at; attempt_count (worker claims, including successful stage progression); max_attempts (30 claims by default); last_error_code; last_error_at.
- lease_token; lease_expires_at; claimed_at; worker_id.
- created_at; updated_at; completed_at.

Use a partial due-job index on (available_at, created_at), a partial expired-lease index, and a unique partial index allowing at most one active job per mission. Store references and operational metadata only; mission content and checkpoints remain in existing mission tables.

RLS is enabled with no browser policies. Revoke table access from anon and authenticated. Do not expose queue rows through the Data API.

## Atomic database operations

1. enqueue_mission_job(mission_id): authenticated RPC. Requires auth.uid(), verifies mission ownership and ready/resumable state, idempotently creates/reactivates one job, updates mission state and writes an event transactionally. Never accepts user_id from the caller.
2. claim_next_mission_job(worker_id): service_role-only RPC. Uses FOR UPDATE SKIP LOCKED, claims one due job or reclaims an expired lease, increments attempts and issues a new random lease token.
3. acknowledge_mission_job(job_id, lease_token): service_role-only RPC. Requires the exact current lease, reads the locked mission status, marks terminal jobs or requeues a non-terminal mission at a bounded future time. The outcome is derived from persisted mission state, not supplied by the worker.
4. fail_mission_job(job_id, lease_token, error_code, retryable): service_role-only RPC. Requires the exact lease, applies bounded exponential backoff and a maximum delay, and fails after max_attempts. Store stable error codes, not raw provider responses or secrets.

Every SECURITY DEFINER function must pin search_path, validate state/ownership, avoid dynamic SQL, and have narrowly scoped EXECUTE grants. A stale worker whose lease has been replaced cannot mutate job state.

## Worker contract

- The authenticated queue API sends the job ID to the Cloudflare Worker after the enqueue transaction commits. The Worker creates a deterministic Workflow instance ID so duplicate trigger requests are safe. The 30-minute scheduled sweep contains no mission ID and recovers jobs if an event trigger was missed. The Worker has no database credentials.
- Authenticate the request with a high-entropy CTRLON_WORKER_SECRET stored as a Cloudflare Worker secret and a Vercel Production environment variable. Never log it or commit it.
- Use the existing Production-only Supabase service-role key in Vercel. Never expose it to client code or Preview.
- Process one stage per Vercel request. The current mission executor has a 60-second route limit; do not stack several provider calls in one request. The protected Vercel worker endpoint waits synchronously for the stage to finish and acknowledges/requeues the job before returning. Cloudflare Workflow steps have a 70-second timeout and retry transient transport failures.
- A stage is one Tavily search, one model-assisted source review, or final report synthesis.
- Persist the checkpoint before acknowledging or requeueing. Requeue a non-terminal mission for a later scheduler tick.
- Worker endpoint has fixed timeout, bounded request body, no arbitrary job selector, no user-controlled URL and no arbitrary tool execution.
- Keep the existing authenticated executor as an explicit manual recovery path during migration.

## Delivery guarantees and failure model

The guarantee is durable at-least-once stage delivery, not universal exactly-once external execution.

- Browser closure does not affect queue state.
- Worker termination leaves a lease that expires and can be reclaimed.
- If a provider succeeds but the worker dies before checkpoint persistence, that call may repeat. Record a stable stage/idempotency key and use provider idempotency where supported. For providers without it, bound retries and document duplicate-cost exposure.
- If checkpoint persistence succeeds but acknowledgement fails, the next worker reads persisted mission state and must not redo a completed stage.
- SKIP LOCKED plus lease-token checks prevent two workers from owning the same active lease.
- Paused, cancelled, completed and failed missions are not requeued automatically.
- A recovery path requeues expired leases and surfaces jobs at their retry ceiling.

## Cost, permissions and autonomy

- Preserve exact-zero-price model selection; never use paid fallback.
- Preserve Tavily's per-mission search cap and add per-job attempt caps.
- The plan allows at most eight steps. A normal mission can require up to 17 worker claims (search + review per step, then report synthesis); a 12-claim ceiling would incorrectly fail a healthy mission. The queue therefore defaults to 30 total claims per job, with a hard schema ceiling of 50. Add a separate failure counter before increasing this ceiling or supporting longer missions.
- Add mission budgets for stage count, provider request count, wall time and retries.
- No arbitrary plugin execution, OAuth actions, external writes or user-impacting side effects in this worker.
- autonomy_level is a preference, not permission to bypass controls.
- Future consequential actions require capability allowlists, scoped credentials, approvals, idempotency and audit events.

## Observability

Mission Studio displays queue state, last progress, next attempt, completed/total stages, total worker claims and a safe human-readable error. Provide manual retry for retryable terminal failures.

Operations are inspectable through mission_jobs, mission_events, Vercel logs and Cloudflare Worker invocation logs. Correlate by job ID, mission ID and lease ID. Never log secrets.

## Rollout, one coordinated release

1. Confirm Cloudflare Workflows eligibility, invocation limits and billing for this account. The `workers.dev` subdomain and Workflow have been provisioned on the Free account; no paid upgrade was made.
2. Build migration/RPCs and test ownership, RLS, concurrent claims, lease expiry, retry ceiling, terminal-state reconciliation and idempotent enqueue against a disposable database or branch. A paid Supabase branch was declined; use free static checks until an approved isolated database is available.
3. Deploy the synchronous protected Vercel worker route and queue-backed start/status APIs, configure the shared worker secret, then enable the Cloudflare Workflow's 30-minute recovery schedule. Pause/cancel controls and their state transitions remain a separate required slice before those states are exposed in the UI.
4. Keep manual execution as an explicit recovery path until queue processing is verified.
5. Enable the 30-minute recovery sweep. Verify a real event-triggered invocation, scheduled recovery, worker claim, provider stage, checkpoint, requeue and completion.
6. Only then enable queue-backed mission start in Production. Deploy once after code, migrations and secrets are ready.

If the current plan cannot provide a reliable scheduler at an acceptable cost, leave jobs queued and disclose the dependency. Do not simulate background execution with browser polling.

## Acceptance criteria

- A mission progresses after the browser is closed.
- Concurrent scheduler calls cannot claim the same active lease.
- Worker termination and stale lease expiry recover without losing saved stages.
- Provider-success/worker-crash duplicate calls are bounded and documented.
- Enqueue is idempotent and user-scoped; cross-user access is impossible.
- Queue tables and worker RPCs are inaccessible to browser clients.
- Missing/invalid worker secret is rejected and never logged.
- Retry/backoff and maximum-attempt behavior pass deterministic tests.
- Paused, cancelled, completed and failed missions are not silently restarted.
- Free-only model selection and cost limits remain enforced.
- Production logs prove a full end-to-end mission without an open browser.

## Documentation references

- https://developers.cloudflare.com/workers/configuration/cron-triggers/
- https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workflows/build/trigger-workflows/

These describe supported primitives; account-specific limits and costs must still be confirmed before activation.
