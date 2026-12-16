# Mission Execution

## Production behavior

The production executor currently performs one bounded stage per authenticated request. Mission Studio drives the repeated requests while the page is active. Completed research, verification and report stages are persisted, so a reload can resume the mission. Closing the browser stops further execution. The production version is not yet a detached background worker.

## Durable background execution (feature branch)

The branch `architecture/durable-mission-worker` contains the implementation in progress for a browser-independent execution path:

1. An authenticated user enqueues a ready or resumable mission through `POST /api/missions/:id/queue`.
2. Supabase stores one active `mission_jobs` row per mission. Ownership is derived from the authenticated mission, never supplied by the browser.
3. The queue API triggers a Cloudflare Workflow immediately after enqueue. A 30-minute scheduled recovery sweep catches missed triggers. Cloudflare has no database credentials.
4. The Vercel worker claims one due job using a service-role-only RPC and a lease token.
5. The existing bounded mission executor performs one stage using the job lease, then the worker acknowledges or schedules a retry.
6. Mission Studio only displays persisted state and polls while an active job exists. Closing the page does not cancel the job.

The queue uses atomic claims, expiring leases, bounded retries and a retry ceiling. Delivery is at-least-once: if a provider succeeds but the checkpoint cannot be saved, that provider call may repeat. This can cause duplicate provider usage, so retries and provider budgets remain bounded.

## Safety and cost boundaries

- Every browser action is authenticated and scoped to the current user's mission.
- Worker endpoints require a high-entropy shared secret and never accept an arbitrary mission ID for claiming.
- Supabase service-role credentials remain server-side.
- Models are selected only when OpenRouter reports exact zero input and output pricing. No paid fallback is attempted.
- Tavily Basic Search is capped at five results per step and ten searches per mission.
- The report may cite only URLs present in saved research results.
- Source excerpts are treated as untrusted input. Model-assisted source comparison is not independent fact checking.
- The worker executes one provider stage per job invocation. It does not execute arbitrary plugins, OAuth actions or external writes.

## Rollout status

The background queue, RPC migration, protected worker routes and Cloudflare Workflow source are on the feature branch. The Cloudflare Worker and EU Workflow have been provisioned, and the protected workers.dev endpoint is enabled. The shared worker secret is not configured, the Supabase migration has not been applied, and the Vercel production worker route is not deployed. The Workflow has no active schedule yet. Do not describe the application as background-autonomous until a closed-browser end-to-end production test succeeds.
