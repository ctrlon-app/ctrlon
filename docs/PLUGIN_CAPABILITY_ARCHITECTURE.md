# CTRLON Plugin & Capability Architecture

## Product rule
The user describes an outcome. CTRLON resolves the required capabilities and coordinates eligible models, plugins, agents and tools. A model is an execution resource, never the owner of mission state or learning.

## Foundation delivered
- Typed, allowlisted plugin catalog with capability descriptions, risk levels and approval defaults.
- User-scoped integration registry in Supabase.
- Authenticated GET /api/plugins and POST /api/plugins.
- Plugin Studio at /app/plugins.
- Append-only execution audit log. Only trusted server-side code can write execution outcomes.
- Transport metadata for native connectors, REST, webhooks and MCP.

## Safety boundary
This foundation does not execute external tools, store provider secrets, install arbitrary MCP servers, or mark an integration connected. A registry entry is only a pending setup request. Before execution, each connector needs a server-side adapter, credential handling, capability grants, approval checks, timeouts, output validation and audit logging.

High-risk capabilities (sending email, changing calendar entries, schema writes, deployments, arbitrary MCP calls) require explicit approval by default. Frontend checks are not a security boundary.

## Initial catalog
Gmail, Google Calendar, GitHub, Supabase, Vercel and a generic MCP transport. The MCP entry is a future connector type; no arbitrary server is executed.

## Execution foundation added
- Deny-by-default server-side capability policy evaluator.
- Typed adapter contract with user, mission, capability and abort-signal context.
- Explicit adapter allowlist registry. The registry starts empty; no plugin can execute until a trusted adapter is implemented and registered.
- Approval state must come from a trusted server-side approval record. A client-supplied boolean is never sufficient.

These are interfaces and policy primitives only. They do not create an OAuth connection, grant capabilities, execute external actions, or mark integrations as connected.

## Next increments
1. Add a dedicated, encrypted credential vault and OAuth connection verification. Never store provider tokens in the general integration config JSON.
2. Add capability request and grant lifecycle with immutable approval records.
3. Implement one read-only native connector end-to-end as the reference adapter.
4. Add a bounded execution worker with timeouts, output validation, idempotency and audit logging.
5. Add REST/webhook adapters, then a constrained MCP client. No arbitrary MCP server installation.
6. Connect the planner to capability discovery and verified capability learning.
7. Add plugin discovery with allowlisting, sandbox tests and explicit activation.

## Current safety boundary
No adapter is registered. All integrations remain pending until an independently verified connection and explicit capability grants exist. The new policy evaluator must be called by every future execution route before adapter dispatch.
