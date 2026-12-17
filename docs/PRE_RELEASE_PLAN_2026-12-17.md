# CTRLON Pre-Release Plan — 2026-12-17

## Goal
Deliver a demonstrable, stable pre-release without changing production until preview acceptance.

## Verified baseline
- GitHub default branch: main.
- Supabase is active and contains missions, mission_steps, mission_events, mission_jobs, agent, workflow, and plugin registry tables.
- Row Level Security is enabled on the inspected public tables.
- Cloudflare Worker ctrlon-mission-orchestrator is deployed with MISSION_QUEUE, a five-minute recovery schedule, and workers.dev enabled.
- Vercel has the current production deployment; telemetry previously showed four 60-second timeouts on /api/missions/[id]/execute, with no runtime errors in a later 30-minute review.
- Current execution budgets are layered: 35-second internal fetch, 40-second execution route, and 45-second worker route. This is configured headroom, not proof every provider call will finish.
- Vercel currently rejects new deployments with HTTP 402 because the daily API deployment limit is exhausted.

## Alternative deployment findings
- GitHub repository ctrlon-app/ctrlon is public. GitHub Actions can run the compatibility and build checks without consuming Vercel deployment quota.
- vinext compatibility scan: 93% compatible, 13 fully supported areas, 2 partial areas (Turbopack loader rules and experimental cacheComponents), no hard blockers detected.
- An isolated vinext Cloudflare build completed successfully and emitted all 15 route handlers plus the 13 application pages.
- Cloudflare Workers Free has a 10 ms CPU limit per invocation. Therefore the successful build does not prove that the full Next.js application is viable on Cloudflare Free at runtime. Benchmark real SSR/API routes before considering it as the primary host.
- Netlify Free supports current Next.js App Router, SSR, Route Handlers, Middleware and Cache Components through its OpenNext adapter. It provides 300 monthly credits, 15 credits per production deploy, free unlimited deploy previews, 1 concurrent build and a hard stop when credits are exhausted. This is the strongest candidate for a Vercel-independent preview and early beta, subject to a real deployment and secret setup.
- Render Free can run a Node.js server but spins down after 15 minutes idle and takes about a minute to wake; it is suitable only as a temporary demo fallback, not for the intended always-available product.

## Pre-release scope
- Authenticated workspace and one goal-first Studio input.
- Website output with schema validation, static HTML preview, saved result and HTML download.
- Clearly labelled deterministic template fallback when no eligible free model is available. Never silently call a paid model.
- Mission planning, persisted steps, bounded supported actions, durable progress and resumability.
- Clear final result and explicit partial/failure state.
- Simple/Control/Expert modes without exposing provider internals.

## Reliability gates
- No long-running provider execution in the browser request lifecycle.
- Background workflow is the mission driver when enabled.
- Atomic job claim, lease token, checkpoint, acknowledgement, idempotent enqueue and bounded retries.
- Retry ceiling and exponential backoff verified.
- Browser closure does not interrupt an enqueued mission.
- Empty/invalid provider responses become persisted structured errors.
- Free-only model selection fails closed.
- Do not claim mission success from HTTP 200 or queue acknowledgement alone.

## Required tests
1. Authenticated user creates own website project; result stored and preview available.
2. No eligible free model produces a clearly labelled template; no paid call.
3. Download produces valid standalone HTML.
4. Authenticated user enqueues own mission; one active job created.
5. Unauthenticated enqueue is rejected.
6. Cross-user mission access is rejected.
7. Duplicate enqueue and Workflow triggers do not create concurrent active jobs.
8. Browser closes after enqueue; worker continues.
9. Provider 429/5xx and empty output produce bounded retry/backoff and terminal state when exhausted.
10. Checkpoint persisted but acknowledgement lost; next run does not repeat completed work.
11. Missing provider secret produces clear setup error, not retry storm.

## Release gates
1. CI, lint, typecheck and production build pass.
2. Preview deployment passes authenticated smoke tests.
3. Website generation, preview, storage and download pass end-to-end.
4. Closed-browser mission test passes.
5. Supabase security warnings and leaked-password protection receive explicit decisions.
6. Only then merge and promote production.

## Principles
- Supabase remains source of truth for users, missions, leases and checkpoints.
- Cloudflare Workflows owns durable scheduling; Vercel/Netlify executes one bounded stage.
- Avoid a second database or production data migration.
- Never claim a feature works without a reproducible test.
