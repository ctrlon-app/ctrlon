# OpenRouter Resilience Kit

A TypeScript toolkit for reliable integrations with the OpenRouter API.

> **Development status:** early extraction scaffold. Not yet ready for production use or publication.

## Intended scope

The first release is intentionally OpenRouter-specific. It is planned to provide:
- Typed model catalog access.
- Endpoint health evaluation.
- API key quota metadata.
- Typed provider errors.
- Configurable chat completion requests.

The package is being extracted from engineering work in CTRLON.APP. It is designed to be usable independently and will not depend on CTRLON, Next.js, Supabase, or mission orchestration.

## Design constraints

- No environment-variable reads inside the library.
- API keys are supplied by the consuming application at runtime.
- Fetch, timeout, and request metadata are configurable.
- No hidden paid fallback or product-specific cost policy.
- Network behavior is testable through an injected fetch implementation.

## Installation

Installation instructions will be added after the package API, tests, and release process are stable.

## License

The intended license is Apache-2.0. The license file and copyright notice will be added after code provenance and rights-holder details have been verified. Until then, this package is not released under an asserted package-specific license.
