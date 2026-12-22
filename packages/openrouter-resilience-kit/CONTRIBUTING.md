# Contributing

Thank you for considering a contribution.

## Development requirements

- Node.js 20 or newer.
- npm.

## Local checks

From this package directory:

```bash
npm install
npm run typecheck
npm test
```

The test script builds the TypeScript sources and runs the Node.js test suite with mocked HTTP responses. Tests must not require a live OpenRouter API key or make real provider requests.

## Contribution expectations

- Keep the package independent of application frameworks and product-specific policy.
- Do not read credentials from environment variables inside library code.
- Do not introduce implicit model switching, hidden retries, or paid/free routing decisions.
- Add tests for success paths and failure modes.
- Document behavior changes and any new configuration options.
- Never commit API keys, access tokens, customer prompts, or provider response data containing secrets.

## Pull requests

Explain the use case, API impact, test coverage, and any compatibility implications. Keep changes focused and update the README when public behavior changes.
