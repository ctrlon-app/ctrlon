type Bucket = {
  timestamps: number[];
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

export type RateLimitCheck = (
  key: string
) => RateLimitResult | Promise<RateLimitResult>;

export interface RpcCapableClient {
  rpc: (
    fn: string,
    args: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: unknown }>;
}

/**
 * Einfacher In-Memory-Sliding-Window-Limiter als Single-Instance-Basis
 * und Fallback, falls der verteilte Limiter (DB) nicht verfügbar ist.
 */
export function createRateLimiter(options: {
  maxRequests: number;
  windowMs: number;
  maxBuckets?: number;
}) {
  const { maxRequests, windowMs, maxBuckets = 5000 } = options;
  const buckets = new Map<string, Bucket>();

  function prune(now: number) {
    if (buckets.size <= maxBuckets) return;
    const cutoff = now - windowMs;
    for (const [key, bucket] of buckets) {
      const fresh = bucket.timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        bucket.timestamps = fresh;
      }
    }
    // Falls weiterhin über dem Limit, älteste Einträge entfernen.
    while (buckets.size > maxBuckets) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  return function check(key: string): RateLimitResult {
    const now = Date.now();
    const cutoff = now - windowMs;

    const current = buckets.get(key);
    const fresh = current
      ? current.timestamps.filter((ts) => ts > cutoff)
      : [];

    if (fresh.length >= maxRequests) {
      const oldestRelevant = fresh[0];
      const retryAfterMs = Math.max(oldestRelevant + windowMs - now, 1000);
      buckets.set(key, { timestamps: fresh });
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    fresh.push(now);
    buckets.set(key, { timestamps: fresh });
    prune(now);

    return { allowed: true, retryAfterSeconds: 0 };
  };
}

/**
 * Verteilter Limiter über die Datenbank (RPC `ctrlon_rate_limit_hit`).
 * Fällt nur dann auf den In-Memory-Limiter zurück, wenn die Migration noch
 * nicht angewendet wurde oder der Admin-Client nicht verfügbar ist.
 * Bei unerwarteten Fehlern wird bewusst fallback genutzt, damit ein
 * Limiter-Ausfall nicht die gesamte Anwendung blockiert.
 */
export function createDistributedRateLimiter(options: {
  maxRequests: number;
  windowMs: number;
  namespace?: string;
  getClient?: () => RpcCapableClient | null;
  maxBuckets?: number;
}): (key: string) => Promise<RateLimitResult> {
  const fallback = createRateLimiter(options);
  const namespace = options.namespace ?? "default";
  const { maxRequests, windowMs } = options;

  return async function check(key: string): Promise<RateLimitResult> {
    const client = options.getClient?.() ?? null;
    if (client) {
      try {
        const result = await client.rpc("ctrlon_rate_limit_hit", {
          p_key: `${namespace}:${key}`.slice(0, 300),
          p_max: maxRequests,
          p_window_ms: windowMs,
        });
        const data = result?.data as
          | { allowed?: unknown; retry_after_seconds?: unknown }
          | null
          | undefined;
        if (
          !result?.error &&
          data &&
          typeof data === "object" &&
          typeof data.allowed === "boolean"
        ) {
          const retry = Number(data.retry_after_seconds);
          return {
            allowed: data.allowed,
            retryAfterSeconds:
              Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : 0,
          };
        }
      } catch {
        // Fallback unten
      }
    }
    return fallback(key);
  };
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}
