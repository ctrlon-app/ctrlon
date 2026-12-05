# CTRLON AI provider connection

## First provider: OpenRouter

The first integration uses OpenRouter as a model gateway. This gives CTRLON one server-side interface for models from OpenAI, Anthropic and Google while keeping the mission state independent from any individual provider.

## Required environment variable

Set `OPENROUTER_API_KEY` in the Vercel project `ctrlon-app` for Preview and Production. The key must remain server-side and must never use a `NEXT_PUBLIC_` prefix.

Optional:
- `NEXT_PUBLIC_APP_URL`: application URL sent as OpenRouter request metadata. Defaults to `https://ctrlon.app`.

## API routes

- `GET /api/ai/models`: authenticated model catalogue across all available OpenRouter providers; models with verified zero input/output pricing are listed first. The response indicates whether the server-side API key is configured.
- `POST /api/ai/chat`: authenticated non-streaming model request. Accepts a model ID and a bounded message list. Returns model output and provider usage metadata.

## Security and product rules

- Provider credentials stay in Vercel environment variables, never in browser code or Supabase user tables.
- Every route requires a valid Supabase user session.
- Requests are schema-validated and bounded.
- The server executes only models whose prompt and completion prices are both explicitly reported as zero by the provider catalogue.
- Paid or unpriced models are blocked server-side. A client-supplied confirmation flag is never accepted as spending authorization.
- No automatic paid fallback, no hidden provider switch and no unapproved actions.
- The model gateway is an execution resource. Mission state, steps and audit events remain in CTRLON's own database.

## Activation checklist

1. Add `OPENROUTER_API_KEY` to Vercel Preview and Production environments.
2. Redeploy after the production deployment quota is available.
3. Sign in and check `GET /api/ai/models`.
4. Run a small test request through `POST /api/ai/chat` using a model explicitly priced at zero for input and output.
5. Add model selection to Mission Studio only after the provider request is verified end to end.
