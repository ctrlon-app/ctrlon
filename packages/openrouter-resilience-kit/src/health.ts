import type { OpenRouterEndpoint } from "./types.js";

export function isHealthyEndpoint(
  endpoint: OpenRouterEndpoint,
  options: { minimumUptime?: number } = {},
): boolean {
  const minimumUptime = options.minimumUptime ?? 80;
  const uptime = endpoint.uptime_last_30m;

  return endpoint.status === 0
    && (uptime == null || (Number.isFinite(uptime) && uptime >= minimumUptime));
}

export function isExplicitlyFreeEndpoint(endpoint: OpenRouterEndpoint): boolean {
  const prompt = Number(endpoint.pricing?.prompt);
  const completion = Number(endpoint.pricing?.completion);

  return endpoint.pricing?.prompt !== undefined
    && endpoint.pricing?.completion !== undefined
    && Number.isFinite(prompt)
    && Number.isFinite(completion)
    && prompt === 0
    && completion === 0;
}
