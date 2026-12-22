# CTRLON Execution Core: Open-Source Extraction Plan

Status: Proposal for implementation. No production code, credentials, customer data or proprietary application modules are released by this document.
Decision: Extract a small, provider-neutral execution library into a separate repository. Keep the CTRLON application, Mission Engine orchestration, database model, UI, authentication, business logic and integrations proprietary.

## 1. Why this component

CTRLON already contains useful execution primitives, but the current implementation is not yet a standalone library:

- `src/lib/ai/openrouter.ts` combines provider-specific HTTP calls, environment access, model catalogue lookup, endpoint health checks, free-tier policy, fallback selection, response parsing and error classification.
- `src/app/api/missions/[id]/execute/route.ts` is coupled to Next.js request handling, Supabase authentication and persistence, mission-step schemas, research providers and CTRLON-specific mission state.
- The production mission executor runs one bounded stage per authenticated request. It is not a detached background worker.
- The durable worker/queue architecture is still a separate rollout and must not be represented as production-ready.
- The plugin/capability registry is a policy and setup foundation; it does not currently execute external tools or connected integrations.

The open-source opportunity is therefore a clean extraction of reusable primitives, not publication of these existing files as-is.

## 2. Scope of the first release

Working name: `ctrlon-execution-core`.

A small TypeScript package for applications that need controlled execution of model/provider tasks. The package should not know about CTRLON, Next.js, Supabase, Vercel, Cloudflare, user accounts or mission database tables.

### Include

1. Provider-neutral contracts:
   - `ModelProvider`
   - `ModelRequest` and `ModelResponse`
   - `ModelMessage`
   - `ProviderCapabilities`
   - `ProviderError` with stable, documented error codes
2. Bounded execution:
   - explicit timeout and maximum output-token limits;
   - maximum attempts and bounded retry policy;
   - caller-provided abort signal;
   - deterministic failure when limits are exhausted.
3. Response validation:
   - caller-supplied validator;
   - structured validation failure distinct from provider/network failure;
   - no implicit repair loop or unbounded model retry.
4. Fallback orchestration:
   - explicit ordered candidate list supplied by the caller;
   - fallback only for configured retryable error classes;
   - no silent provider switch and no implicit paid fallback.
5. Observability hooks:
   - typed lifecycle events and safe metadata;
   - never expose API keys, raw authorization headers or full provider payloads by default.

### Exclude

- CTRLON mission planning, decomposition, memory, evaluation and report synthesis.
- Supabase schemas, authentication, RLS, RPCs and persistence.
- Browser, web research, Tavily and source verification.
- Plugin execution, MCP client/server support, OAuth, credential vaults and external writes.
- UI, billing, quotas tied to a specific provider account, and any CTRLON customer data.
- Any autonomous background worker or scheduler.

## 3. Proposed public API

The API below is a design target, not an existing implementation:

```ts
export interface ModelProvider {
  readonly id: string;
  generate(request: ModelRequest, options?: ProviderCallOptions): Promise<ModelResponse>;
}

export interface ModelRequest {
  model: string;
  messages: ModelMessage[];
  maxOutputTokens: number;
  responseFormat?: "text" | "json";
}

export interface ExecutionPolicy {
  timeoutMs: number;
  maxAttempts: number;
  retryableErrorCodes: readonly string[];
  validate?: (response: ModelResponse) => void | Promise<void>;
}

export interface ExecutionResult {
  response: ModelResponse;
  providerId: string;
  model: string;
  attempts: number;
}
```

The final API must be agreed through tests before the first stable release. Provider-specific options belong in provider adapters, not in the core contract.

## 4. Architecture boundary

```text
Host application (CTRLON or another product)
  - auth, user permissions, mission state, budgets, audit persistence
  - chooses allowed providers/models and supplies explicit execution policy
                    |
                    v
ctrlon-execution-core (open source)
  - provider-neutral contracts
  - bounded attempts and timeout handling
  - validation and explicit fallback policy
  - typed lifecycle events
                    |
                    v
Provider adapter (separate adapter or host-owned implementation)
  - API transport, credentials, provider response mapping
  - provider-specific rate limits and error classification
```

The host application remains responsible for authorization, spending approval, credential storage, data retention and user-facing disclosure. The library must never infer permission to spend money or perform consequential actions.

## 5. Repository and licensing

Create a new, independent public repository named `ctrlon-execution-core`. Do not add a license to the existing `ctrlon-app/ctrlon` repository and do not change its visibility.

License decision: defer public licensing until the package boundary, code provenance and intended adoption model are confirmed. MIT is the default recommendation if the priority is frictionless reuse and broad adoption, including commercial use. Apache-2.0 is preferable if an explicit patent grant and contributor patent terms are important. Neither license improves programme eligibility by itself. Once source is publicly distributed under a license, downstream recipients can generally rely on that grant; do not treat the license as a reversible experiment or choose it based on whether a Claude application succeeds.

Before the first public commit:
- ensure every published line is newly written or clearly owned by the project;
- remove secrets, environment values, private endpoints, customer data and internal operational details;
- check dependencies and copied snippets for compatible licenses;
- add LICENSE, README, SECURITY.md, CONTRIBUTING.md and a minimal Code of Conduct;
- state clearly that the package is experimental until API stability and compatibility guarantees are defined.

The existing CTRLON repository is not the package repository and remains the proprietary application.

## 6. Implementation sequence

### Phase 0 — Boundary and ownership
- Confirm package name and repository availability.
- Review code provenance and dependencies.
- Agree MIT or Apache-2.0.
- Create the separate repository; keep it independent of the app's build and release process.

### Phase 1 — Core contracts
- Create a minimal TypeScript package with no runtime dependency.
- Define provider, request, response, error and policy contracts.
- Add strict TypeScript configuration and public exports.
- Add unit tests for invalid policy values and malformed provider results.

### Phase 2 — Execution engine
- Implement timeout and AbortSignal handling.
- Implement bounded attempts and deterministic retry classification.
- Implement explicit fallback ordering.
- Validate structured output through caller-provided validators.
- Add tests for timeout, abort, retry exhaustion, non-retryable errors, validation failure and fallback selection.

### Phase 3 — Reference adapter
- Build an optional OpenRouter adapter in a separate adapter package or example.
- Keep API-key lookup outside the core and inject credentials through the adapter constructor.
- Do not copy CTRLON's free-tier policy or preferred model catalogue into the generic core.
- Test response parsing and provider error mapping with mocked HTTP responses.

### Phase 4 — Documentation and release
- Provide a quick start, provider adapter guide, error reference and security model.
- Add CI for typecheck, lint, tests and package build.
- Publish a prerelease only after all checks pass.
- Tag a stable release only after API review and a consuming example pass.

### Phase 5 — Adoption evidence
- Integrate the package into a small isolated test harness first.
- Only then evaluate whether a narrow adapter can replace part of CTRLON's existing provider layer.
- Track genuine external users, issues, independent contributions and downstream dependencies. Never manufacture activity or claim adoption before it exists.

## 7. Definition of done for v0.1

- Package builds independently of the CTRLON application.
- No Next.js, Supabase or CTRLON runtime imports.
- No credentials or environment reads inside the core.
- All execution paths have bounded time and attempt limits.
- Retry and fallback behavior is explicit, deterministic and covered by tests.
- Structured validation failures are distinguishable from provider failures.
- CI passes from a clean checkout.
- README includes limitations and makes no claim of production autonomy.
- License and ownership review is complete before public source release.

## 8. Anthropic OSS programme: factual position

The applicant reports having worked on multiple projects for more than two years; the CTRLON project and the dedicated GitHub account `ctrlon-app` were only created in November 2026. These are separate facts. Anthropic's two-year condition applies to the GitHub account used to authenticate the application, not to the age of CTRLON or the applicant's general software experience. If the application was authenticated with `ctrlon-app`, this account-age condition is not met. If an older GitHub account was used, its creation date and standing must be checked instead. Prior project work may also be relevant to the public-activity and OSI-license requirements, but only where public GitHub evidence shows qualifying contributions to an OSI-licensed project. Do not assume that general project experience alone satisfies those requirements. A newly created repository cannot retroactively change the account or contribution facts at the time of the already-submitted application.

The numeric contribution tracks and Ecosystem Impact Track require genuine, independently verifiable evidence. A newly published package with no downstream use does not establish ecosystem impact. Reassess eligibility using the actual GitHub identity used in the submitted application and verifiable contribution history; do not make a second submission merely to accelerate review.

## 9. Open decisions

- Final package name: `ctrlon-execution-core` (working name).
- License: MIT or Apache-2.0.
- Separate repository creation: required before source publication.
- Whether the first adapter is OpenRouter or a mock-only reference adapter.
- Whether provider adapters live in separate repositories or a monorepo after the core API stabilizes.
