import {
  createDistributedRateLimiter,
  type RateLimitCheck,
  type RpcCapableClient,
} from "@/lib/rate-limit";
import { getAdminClient, jsonError } from "./core";

let cachedAdmin: RpcCapableClient | null | undefined;

function getRateLimitClient(): RpcCapableClient | null {
  if (cachedAdmin === undefined) {
    cachedAdmin = getAdminClient() as RpcCapableClient | null;
  }
  return cachedAdmin;
}

/**
 * Verteilter Limiter für mutierende API-Aufrufe (DB-gestützt, Fallback in-memory).
 */
export const mutationRateLimit = createDistributedRateLimiter({
  maxRequests: 60,
  windowMs: 5 * 60 * 1000,
  namespace: "mutation",
  getClient: getRateLimitClient,
});

/**
 * Strengerer Limiter für teure Operationen (Modellausführung, Plan-Generierung).
 */
export const executionRateLimit = createDistributedRateLimiter({
  maxRequests: 20,
  windowMs: 5 * 60 * 1000,
  namespace: "execution",
  getClient: getRateLimitClient,
});

export async function checkRateLimit(
  limiter: RateLimitCheck,
  userId: string
): Promise<Response | null> {
  const rate = await limiter(userId);
  if (rate.allowed) return null;
  return jsonError(
    "Du hast zu viele Anfragen in kurzer Zeit gesendet. Bitte warte kurz.",
    429,
    { headers: { "Retry-After": String(rate.retryAfterSeconds) } }
  );
}

export function isMissingTableError(
  error: { code?: string | null } | null | undefined
): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

export function isMissingFunctionError(
  error: { code?: string | null } | null | undefined
): boolean {
  return (
    error?.code === "42883" ||
    error?.code === "PGRST202" ||
    error?.code === "PGRST203"
  );
}

export const MIGRATION_REQUIRED_MESSAGE =
  "Diese Funktion erfordert eine noch nicht angewendete Datenbank-Migration.";

export async function readJsonBody(
  request: Request
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  try {
    const data = await request.json();
    return { ok: true, data };
  } catch {
    return { ok: false, response: jsonError("Ungültige Anfrage.", 400) };
  }
}
