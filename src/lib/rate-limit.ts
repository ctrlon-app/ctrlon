type Bucket = {
  timestamps: number[];
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

/**
 * Einfacher In-Memory-Sliding-Window-Limiter als Single-Instance-Basis.
 * Hinweis: Für Multi-Instance-/Serverless-Produktion auf Upstash Redis
 * oder Supabase-basiertes Rate-Limiting erweitern.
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
