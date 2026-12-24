# CTRLON AI provider and routing architecture

## Responsibilities

- **CTRLON is the orchestrator and policy authority.** It selects a model for each task, applies privacy and approval policies, enforces cost limits, records usage, and executes the mission.
- **Every model host is an independent provider adapter.** APINEX, OpenRouter, Google AI Studio, Groq, NVIDIA NIM, Cloudflare Workers AI, and other hosts are peers. No single provider is assumed to expose every model.
- **Free-LLM is the discovery/catalog source and an optional router implementation, not a universal cloud API key.**

## Free-LLM integration boundary

The upstream nejib1/Free-LLM project has two distinct parts:

1. A public catalog (data/providers.json, published as https://free-llm.com/catalog.json) describing free-tier providers, model IDs, OpenAI compatibility, base URLs, verification state, and signup/rate-limit notes.
2. A local router (router/) that runs on a user's own machine at localhost:4000, stores provider keys locally encrypted, and routes requests among keys configured on that machine.

The local router is not a hosted multi-tenant API. Pointing Vercel's server-side gateway at a user's localhost will not work, and deploying the local router as one shared service would change its trust boundary and expose cross-user credentials unless it were redesigned for tenant isolation. CTRLON must not silently do either.

CTRLON should consume the public Free-LLM catalog as discovery metadata, filter to verified OpenAI-compatible free-tier entries, and only route to a provider after that provider has an explicit, securely stored connection for the current user. The live catalog is informational: a truly_free label or zero price does not remove provider rate limits or guarantee that a user's key cannot incur charges outside its free quota. The free_only policy must remain fail-closed and must never infer unlimited/no-charge usage from the catalog alone.

## APINEX

APINEX is one independent provider adapter. It is not the global router and must never be treated as a universal route for other providers. APINEX model IDs are no longer fabricated or silently assumed; only explicitly configured model IDs are advertised. Built-in agents have no APINEX-specific preferred model and let CTRLON's router choose from the connected, policy-eligible catalog.

## Current implementation boundary

- CTRLON's internal routeModel chooses among connected model records.
- Authenticated GET /api/providers/catalog reads the public Free-LLM catalog and returns only verified, OpenAI-compatible entries marked truly_free, with model and quota metadata. It is discovery only; it does not store keys or mark providers as connected.
- OpenRouter and APINEX are independent OpenAI-compatible provider entries.
- APINEX model IDs are configured explicitly with CTRLON_APINEX_MODELS; absent this setting, APINEX can be connected but contributes no selectable models.
- User provider credentials are now stored in Supabase Vault. The `provider_connections` table stores only a Vault secret reference; direct authenticated INSERT/UPDATE/DELETE is revoked. Authenticated users can only save or delete their own provider through guarded RPC functions. Decrypted credentials are resolvable only by `service_role` and are passed to model calls server-side.
- Settings now includes a Free-LLM provider picker. `POST /api/providers/connect` rechecks the live catalog, accepts only verified `truly_free` OpenAI-compatible providers, validates the HTTPS host, checks the API key against `/models`, and only then stores the credential. `DELETE /api/providers/[providerKey]` deletes both the connection and its Vault secret.
- Chat and mission execution resolve custom provider credentials through a server-only helper. Secrets are not included in provider status responses or browser storage.
- The current implementation deliberately supports only catalog-verified free providers. Provider quota exhaustion returns an error; it never triggers a paid fallback. Free catalog labels cannot guarantee that a provider will never charge outside its advertised free quota, so each provider's terms and quotas still need to be reviewed before connection.

## Non-negotiable safeguards

- Keep CTRLON_COST_MODE=free_only and CTRLON_ALLOW_PAID_FALLBACK=false in production.
- No silent fallback from a free model to a paid model.
- Never store provider API keys in plaintext or expose them through API responses, logs, analytics, or browser storage.
- A provider marked free by a catalog is not automatically trusted as zero-cost for all use. Validate the provider's actual terms and fail closed on unknown billing semantics.
- Do not route all requests through APINEX.
