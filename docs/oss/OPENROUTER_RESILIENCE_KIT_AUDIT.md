# OpenRouter Resilience Kit: extraction audit

Status: preparation branch; not a release approval.

## Repository baseline

- Source repository: `ctrlon-app/ctrlon`
- Baseline branch: `main`
- Baseline commit inspected: `38254dafd077926563b48865532d3bcdee2d0728`
- Repository visibility: public
- Maintainer access observed: admin, maintain, push
- The repository root currently has no `LICENSE` file.
- The root README is still primarily the Next.js starter README.
- Root package metadata marks the application package as private.
- The root TypeScript configuration is strict.
- An existing GitHub Actions workflow runs application checks (TypeScript, ESLint, Next.js build) and a PostgreSQL-backed SQL test.
- No dedicated OpenRouter unit-test suite was found in the code-search results. This is not proof that no related tests exist elsewhere.

## Existing OpenRouter implementation

Primary source: `src/lib/ai/openrouter.ts`.

Observed capabilities:
- OpenRouter model catalog lookup.
- Free text model filtering based on explicit zero prompt/completion pricing.
- Endpoint health checks and uptime threshold.
- API key usage and free daily request quota lookup.
- Chat completion requests.
- Provider error normalization and rate-limit classification.
- Retry and fallback logic, including a no-reasoning retry and OpenRouter free-router fallback.

Current product coupling that must not cross the package boundary:
- `process.env.OPENROUTER_API_KEY` is read inside the module.
- Product-specific `HTTP-Referer` and `X-Title: CTRLON` headers.
- German CTRLON-specific user-facing error messages.
- The `createFreeOpenRouterCompletion` flow and its mission-oriented fallback behavior.
- Product decisions such as zero-price-only execution.

The package must instead receive credentials, fetch implementation, request metadata, timeouts, and routing policy through explicit options. It must not read environment variables or depend on Next.js, Supabase, mission state, or CTRLON UI code.

## Proposed first package boundary

`packages/openrouter-resilience-kit`

Initial scope:
- Typed OpenRouter model and endpoint metadata.
- Model catalog client.
- Endpoint health evaluation.
- Key quota metadata client.
- Typed provider errors.
- Completion client with configurable request metadata and timeout.

Deferred from the first package release:
- CTRLON mission orchestration.
- CTRLON-specific zero-cost business policy.
- Preferred model lists tied to product workflows.
- Product-specific user messages and HTTP response mapping.
- Multi-provider abstractions.

## License and provenance gate

The intended license is Apache-2.0 and the stated intended rights holder is the maintainer personally. Before adding the license or publishing a release, verify:
1. The maintainer's legal name for the copyright notice.
2. That the extracted implementation is personally owned and not subject to employer, contractor, or company assignment.
3. Whether prior contributions or third-party code require attribution or permission.
4. Whether any applicable dependency license or upstream terms affect distribution.

The repository currently has no root license. This preparation branch does not add a license to the whole CTRLON application. Apache-2.0 is intended to apply only to the package directory once the provenance review is complete.

## Verification still required

- Full repository tree and history review, including historical secrets and third-party contributions.
- Complete call-site and dependency review for every extracted symbol.
- Add package-level unit tests using mocked fetch responses.
- Add package CI checks and ensure the root workflow triggers for package changes.
- Run package typecheck, tests, build, and the full CTRLON application checks.
- Review generated package contents before any npm publication.


## Source-file history review (2026-12-22)

The GitHub commit history for `src/lib/ai/openrouter.ts` returned 38 commits. The returned commit entries all identify the same GitHub account (`ctrlon-app`) as author. The visible history includes iterative work on model discovery, endpoint health, free-model eligibility, request timeouts, error diagnostics, fallback behavior, and quota handling.

This is useful provenance evidence, but it is not legal proof of personal copyright ownership. The GitHub account identity and commit email do not establish whether the code was created outside employment/contractor obligations or whether any assignment applies.

The root repository has no `LICENSE` file. Public visibility alone does not grant permission to reuse or relicense its code. The planned standalone package should therefore be treated as an independently implemented extraction until ownership and provenance are confirmed. Avoid copying code from files with unclear authorship or third-party origin.


## Integration status

The CTRLON adapter now delegates these shared OpenRouter operations to the package:
- Public model catalog lookup.
- Endpoint metadata lookup and healthy/free endpoint evaluation.
- API key usage and quota metadata.

CTRLON-specific policy remains in `src/lib/ai/openrouter.ts`, including preferred free-model ordering, the zero-cost execution rule, mission fallback orchestration, and localized application errors.

Chat completion transport is intentionally still in the existing CTRLON module. Its current error mapping retains provider metadata, daily free-quota classification, generation diagnostics, and reasoning-specific recovery behavior. Move it only after the package API has equivalent test coverage and the adapter preserves those semantics.

The package remains a pre-release module inside the source repository while a standalone repository location is decided. No application behavior has been changed by the extraction work.


## Integration build gate (2026-12-22)

A first adapter pass delegated model catalog lookup, endpoint metadata/health evaluation, and key quota metadata to the package. TypeScript, package build, package tests, and ESLint passed. The full Next.js production build failed after the application module imported the package directly.

Changing the import to an extensionless path did not resolve the production-build failure. The application module was therefore restored byte-for-byte from the baseline `main` version. No CTRLON runtime changes remain in this branch.

Decision: keep the package isolated until it is integrated through a proper package/workspace boundary and a reproducible Next.js build passes. Do not merge an application integration that fails the production build. The package's own checks had already passed independently.


## Dependency audit (2026-12-22)

A local `npm audit` against the repository lockfile reported two transitive development-tool advisories:
- Critical: `cross-spawn@7.0.6`, pulled in by ESLint.
  - GHSA-ghv9-86vm-4v8m
  - GHSA-m6qr-m48x-3xhh
  - GHSA-w3gc-668g-rf8f
- Low: `minimatch@11.0.9`, pulled in by the TypeScript ESLint parser.

The dependency tree places both in the lint/type-tooling chain, not in the application's direct runtime dependencies. npm reports a fix as available for both. They have not been changed in this extraction branch because updating the application's dependency lockfile is a separate maintenance change and should receive its own validation. Re-run `npm audit` after that update and confirm the exact resolved versions.
