# Security Policy

## Supported versions

The project is in pre-release development. No stable release or support window has been announced.

## Reporting a vulnerability

Please do not publish exploitable details in a public issue or pull request. Use GitHub's private vulnerability reporting feature for this repository when available. If private reporting is unavailable, contact the repository maintainer privately through GitHub and request a secure reporting channel.

## Credential handling

- Never commit OpenRouter API keys or other credentials.
- Keep API keys in the consuming application's server-side secret store.
- Do not send API keys in issue reports, logs, screenshots, or example code.
- Use mocked fetch responses in tests. Tests must not make live provider requests.

## Scope

Report vulnerabilities in this package's request handling, authentication headers, response parsing, endpoint selection, retry behavior, or error handling. Security issues in consuming applications should be reported to their respective maintainers.
