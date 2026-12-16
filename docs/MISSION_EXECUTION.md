# Mission Execution

The Mission Studio Research Agent runs a persisted, resumable execution loop.

## Lifecycle

1. A draft mission is planned into 3–8 ordered steps.
2. `POST /api/missions/:id/execute` performs one stage per invocation: one Tavily Basic Search for a step without stored research, then model-assisted review of the saved excerpts on the next invocation.
3. Each completed step is persisted before the next step starts.
4. After all steps are reviewed, CTRLON synthesizes and stores the final report in `missions.result`.
5. The Mission Studio continues invoking the endpoint and refreshes persisted state after every stage. Reloading the page does not discard progress; the user can resume a running mission.

## Safety and cost boundaries

- Every request is authenticated and scoped to the current user's mission.
- Models are selected only when OpenRouter reports exact zero input and output pricing. No paid fallback is attempted.
- Tavily Basic Search is capped at five results per step and ten searches per mission.
- Each step and the final report use persisted leases to prevent concurrent execution. A stale lease can be reclaimed after 90 seconds. Attempt counts, timestamps and retryability are retained in the mission state so failures can be diagnosed and resumed without losing completed work.
- The report may cite only URLs present in saved research results.
- Source excerpts are treated as untrusted input. Model-assisted source comparison is explicitly not represented as independent fact checking.
- The executor performs one provider stage per HTTP request to keep serverless execution bounded. Persisted checkpoints make it resumable.

## Current limitations

- Each planned step currently receives one bounded search query, not open-ended iterative browsing.
- Search results are excerpts, not full-page retrieval or independent primary-source verification.
- Execution continues while the Mission Studio client is active. It resumes after reload, but it is not yet a detached background worker that runs after the browser is closed.
- The user must explicitly start the mission. The client stops waiting after five consecutive lease conflicts instead of retrying indefinitely. No external actions, paid models, or connector writes are performed.
