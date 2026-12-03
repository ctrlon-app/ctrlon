# CTRLON Plugin & Capability Architecture

## Product rule

The user describes an outcome. CTRLON resolves the required capabilities and coordinates eligible models, plugins, agents and tools. A model is an execution resource, never the owner of mission state or learning.

## Foundation delivered

- A typed, allowlisted plugin catalog with capability descriptions, risk levels and approval defaults.
- User-scoped integration registry in Supabase.
- Authenticated `GET /api/plugins` catalog and connection overview.
- Authenticated `POST /api/plugins` to register an integration as `pending_setup`.
- Append-only execution audit log table with mission ownership checks.
- Transport metadata for native connectors, REST, webhooks and MCP.

## Safety boundary

This foundation deliberately does not execute external tools, store API secrets, install arbitrary MCP servers, or mark an integration connected. A registry entry is only a pending setup request. Before execution is enabled, each connector needs a server-side adapter, credential handling, capability-level grants, approval checks, timeouts, output validation and audit logging.

High-risk capabilities (sending email, changing calendar entries, schema writes, deployments, arbitrary MCP calls) require explicit approval by default. The frontend is not a security boundary; all permission checks must be enforced server-side.

## Initial catalog

- Gmail: search/read, draft and send (send requires approval).
- Google Calendar: read, create and update (writes require approval).
- GitHub: repository read, issue creation and pull-request creation.
- Supabase: schema read, read-only SQL and schema writes.
- Vercel: deployment read and deployment creation.
- Generic MCP server: registered as a future connector transport; no arbitrary server is executed.

## Planned next increments

1. Connector OAuth / credential vault and connection verification.
2. Capability grants and a server-side permission evaluator.
3. Adapter interface and isolated execution worker.
4. MCP client transport plus REST/webhook adapters.
5. Mission planner integration and verified capability learning.
6. Plugin discovery with allowlisting, sandbox tests and explicit activation.
