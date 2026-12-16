# CTRLON Mission Scheduler

This Cloudflare Worker is a scheduler only. It has no database credentials and does not execute mission stages. Every minute it sends one authenticated request to the protected Vercel endpoint. Vercel claims at most one durable job from Supabase and executes one bounded stage.

## Required secret

Configure `CTRLON_WORKER_SECRET` as a Cloudflare Worker secret. Configure the exact same high-entropy value as `CTRLON_WORKER_SECRET` in the Vercel Production environment. Never put it in this repository, Wrangler vars, logs, or chat.

Generate a value locally, for example:

```bash
openssl rand -base64 48
```

Set the secret without putting its value in shell history:

```bash
npx wrangler secret put CTRLON_WORKER_SECRET
```

Set the matching value in Vercel's Production environment variables using its secure dashboard or secret-management workflow.

## Deploy

From this directory:

```bash
npx wrangler deploy
```

The Cron Trigger is created by the deployment. Cloudflare may take several minutes to propagate a changed schedule.

## Verify

1. Confirm the Worker exists and has the `* * * * *` Cron Trigger.
2. Confirm the Worker secret is configured.
3. Confirm Vercel Production has the matching secret and the existing server-only `SUPABASE_SERVICE_ROLE_KEY`.
4. Inspect Cloudflare Worker invocation logs and Vercel logs. The scheduler logs only HTTP status, never the secret or response body.
5. Start a test mission, close the browser, and verify persisted steps advance to completion.

Do not deploy or enable the trigger until the database migration and Vercel worker routes are deployed together. The schedule must not point at an endpoint that is not yet ready.
