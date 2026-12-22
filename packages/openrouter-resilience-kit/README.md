# OpenRouter Resilience Kit

A TypeScript toolkit for reliable integrations with the OpenRouter API.

> **Development status:** early extraction scaffold. Not yet ready for production use or publication.

## Intended scope

The first release is intentionally OpenRouter-specific. It provides:
- Typed model catalog access.
- Endpoint health evaluation.
- API key quota metadata.
- Typed provider errors.
- Configurable chat completion requests.
- Opt-in retry and explicitly selected model fallback.

The package is being extracted from engineering work in CTRLON.APP. It is designed to be usable independently and does not depend on CTRLON, Next.js, Supabase, or mission orchestration.

## Design constraints

- No environment-variable reads inside the library.
- API keys are supplied by the consuming application at runtime.
- Public model-catalog and endpoint metadata requests work without an API key; key-usage and completion requests require one.
- Fetch, timeout, and request metadata are configurable.
- No implicit model switching or paid/free policy.
- Network failures are not retried automatically: the provider may already have processed and billed the request.
- Retry and fallback behavior must be explicitly configured by the caller.

## API example

```ts
import { OpenRouterClient } from "openrouter-resilience-kit";

const client = new OpenRouterClient({
  apiKey: process.env.OPENROUTER_API_KEY!,
  referer: "https://your-app.example",
  appName: "Your application",
  timeoutMs: 12_000,
});

const models = await client.listModels("reasoning");
const usage = await client.getKeyUsage();

const result = await client.createChatCompletion({
  model: "openai/model-id",
  messages: [{ role: "user", content: "Hello" }],
});

console.log({ modelCount: models.length, usage, answer: result.content });
```

### Explicit fallback and retry

Fallback models are never selected automatically. Supply the ordered list and retry count at the call site:

```ts
const result = await client.createChatCompletionWithFallback(
  {
    model: "openai/primary-model",
    messages: [{ role: "user", content: "Hello" }],
  },
  {
    fallbackModels: ["anthropic/backup-model"],
    maxAttemptsPerModel: 2,
    retryDelayMs: 300,
  },
);
```

Only configured HTTP rate-limit/server responses are retried. Authentication and request errors are terminal. Network failures are not retried because the completion may already have been processed upstream.

## Installation

Installation instructions will be added after the package API, tests, and release process are stable.

## License

The intended license is Apache-2.0. The license file and copyright notice will be added after code provenance and rights-holder details have been verified. Until then, this package is not released under an asserted package-specific license.
