# Durable Mission Execution Architecture

Status: Architecture decision record; not enabled in production.
Baseline: main at b2db6fcda33ad59e185e4435d088733381a66eb9.
Date: 2026-12-16.

## Decision

Use a database-backed mission job queue and a scheduled server-side worker. Supabase Postgres is the source of truth for queue state, leases, checkpoints and events. Supabase Cron (pg_cron) invokes a protected Vercel Function through pg_net. The worker claims one job atomically, executes one bounded mission stage, persists the checkpoint, then acknowledges or requeues the job. The browser only starts, pauses, cancels and observes work. Closing it must not stop execution.

Do not use a long-lived in-memory process, a browser polling loop as the execution engine, or a Vercel Cron schedule that may be too infrequent for useful mission progress.

## Observed infrastructure

- Supabase organization plan: Free.
- pg_cron, pg_net and pgmq are available in the extension catalogue but are not installed.
- Supabase Vault and pgcrypto are installed.
- No Supabase Edge Functions are deployed.
- Existing durable mission state lives in missions, mission_steps and mission_events. workflow_runs is a separate workflow feature and is not the mission queue.
- Vercel project API does not expose a reliable plan/quota detail.
- Current executor is a bounded HTTP endpoint called repeatedly by the Mission Studio client. It resumes after reload but does not continue after the browser is closed.

Supabase docs describe Cron as pg_cron and scheduled HTTP invocation as pg_cron + pg_net. Supabase Queues is based on pgmq. The initial design uses an application-owned queue table to keep ownership, RLS and job state explicit; pgmq remains an option if queue volume later warrants it.

The Supabase Free plan and this specific project must be checked for Cron eligibility, active-job limits and runtime/network quotas before enabling the scheduler. Extension catalogue availability alone is not proof that installation and scheduling are permitted.

## Topology

```text
Mission Studio -- authenticated start/status/pause/cancel --> Next.js API
     |                                                        |
     |                                                        v
     |                                              Supabase Postgres
     |                                              missions / steps / events
     |                                              mission_jobs + RPCs
     |                                                        ^
     |                                     pg_cron + pg_net   |
     |                                                        |
     +-- status-only polling                       Vercel worker endpoint
                                                  secret-authenticated
                                                  service-role client
                                                  claim -> one stage -> checkpoint
                                                  acknowledge / requeue / retry
                                                            |
                                                            v
                                                    OpenRouter / Tavily
```

The scheduler is independent of the browser and user session. The worker never accepts an arbitrary mission ID from an unauthenticated caller; it claims eligible work from the database.

## Durable job table

Add public.mission_jobs with:
- id UUID primary key; mission_id UUID FK; user_id UUID copied from mission.
- status: queued, running, completed, failed, cancelled.
- available_at; attempt_count; max_attempts; last_error_code; last_error_at.
- lease_token; lease_expires_at; claimed_at; worker_id.
- created_at; updated_at; completed_at.

Use a partial due-job index on (available_at, created_at), a partial expired-lease index, and a unique partial index allowing at most one active job per mission. Store references and operational metadata only; mission content and checkpoints remain in existing mission tables.

RLS is enabled with no browser policies. Revoke table access from anon and authenticated. Do not expose queue rows through the Data API.

## Atomic database operations

1. enqueue_mission_job(mission_id): authenticated RPC. Requires auth.uid(), verifies mission ownership and ready/resumable state, idempotently creates/reactivates one job, updates mission state and writes an event transactionally. Never accepts user_id from the caller.
2. claim_next_mission_job(worker_id): service_role-only RPC. Uses FOR UPDATE SKIP LOCKED, claims one due job or reclaims an expired lease, increments attempts and issues a new random lease token.
3. acknowledge_mission_job(job_id, lease_token, outcome): service_role-only RPC. Requires the exact current lease. Marks terminal jobs or requeues a non-terminal mission at a bounded future time.
4. fail_mission_job(job_id, lease_token, error_code, retryable): service_role-only RPC. Requires the exact lease, applies bounded exponential backoff with jitter and a maximum delay, and fails after max_attempts. Store stable error codes, not raw provider responses or secrets.

Every SECURITY DEFINER function must pin search_path, validate state/ownership, avoid dynamic SQL, and have narrowly scoped EXECUTE grants. A stale worker whose lease has been replaced cannot mutate job state.

## Worker contract

- Authenticate using a high-entropy CTRLON_WORKER_SECRET stored encrypted in Vercel Production and in Supabase Vault for the scheduled request. Compare safely; never log it.
- Use the existing Production-only Supabase service-role key. Never expose it to client code or Preview.
- Process one stage per invocation initially. The current mission executor has a 60-second route limit; do not stack several provider calls in one request.
- A stage is one Tavily search, one model-assisted source review, or final report synthesis.
- Persist the checkpoint before acknowledging or requeueing. Requeue a non-terminal mission for the next scheduler tick.
- Worker endpoint has fixed timeout, bounded request body, no arbitrary job selector, no user-controlled URL and no arbitrary tool execution.
- Keep the existing authenticated executor as an explicit manual recovery path during migration.
- pg_net enqueueing an HTTP request is not proof of worker completion. Monitor cron run history, pg_net responses and Vercel logs.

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
- Add mission budgets for stage count, provider request count, wall time and retries.
- No arbitrary plugin execution, OAuth actions, external writes or user-impacting side effects in this worker.
- autonomy_level is a preference, not permission to bypass controls.
- Future consequential actions require capability allowlists, scoped credentials, approvals, idempotency and audit events.

## Observability

Mission Studio displays queue state, last progress, next attempt, completed/total stages, retry count and a safe human-readable error. Provide manual retry for retryable terminal failures.

Operations are inspectable through mission_jobs, mission_events, cron.job, cron.job_run_details, net._http_response (short-lived) and Vercel logs correlated by job ID, mission ID and lease ID. Never log secrets.

## Rollout, one coordinated release

1. Confirm Supabase Free plan Cron eligibility and project-specific limits. Confirm pg_cron and pg_net can be enabled. Do not silently upgrade or create paid infrastructure.
2. Build migration/RPCs and test ownership, RLS, concurrent claims, lease expiry, retry ceiling, pause/cancel and idempotent enqueue against a disposable database or branch.
3. Build worker route, secret provisioning, queue-backed start/pause/cancel/status APIs and status-only Mission Studio polling.
4. Keep manual execution as an explicit recovery path until queue processing is verified.
5. Configure one scheduled tick using Vault-backed secrets. Verify a real scheduled HTTP invocation, worker claim, provider stage, checkpoint, requeue and completion.
6. Only then enable queue-backed mission start in Production. Deploy once after code, migrations and secrets are ready.

If the current Free plan cannot provide a reliable scheduler, leave jobs queued and disclose the plan/worker dependency. Do not simulate background execution with browser polling or an unsuitable Vercel Cron cadence.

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

- https://supabase.com/docs/guides/queues
- https://supabase.com/docs/guides/cron
- https://supabase.com/docs/guides/functions/schedule-functions
- https://supabase.com/docs/guides/database/extensions/pg_net

These describe supported primitives; actual project-level availability and quotas still require verification.
