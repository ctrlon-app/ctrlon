/**
 * Redaktion für Lerndaten: Secrets und lange Freitexte sollen nicht
 * unnötig im Outcome Ledger oder in Evidenzdaten landen.
 */

const SENSITIVE_KEY_PATTERN =
  /(secret|token|password|passwd|api[_-]?key|authorization|cookie|service[_-]?role|private[_-]?key|credential|bearer)/i;

const SECRET_VALUE_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\bsk-[A-Za-z0-9_-]{12,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g,
  /\b(?:api[_-]?key|token|secret)\s*[:=]\s*[^\s,;]{6,}/gi,
];

export const REDACTED_VALUE = "[redacted]";

export function redactText(value: string, maxLength: number = 400): string {
  let result = value;
  for (const pattern of SECRET_VALUE_PATTERNS) {
    result = result.replace(pattern, REDACTED_VALUE);
  }
  const trimmed = result.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, Math.max(0, maxLength - 1))}…`;
}

export function redactValue(
  value: unknown,
  options: { depth?: number; maxDepth?: number; maxString?: number; maxArray?: number } = {}
): unknown {
  const maxDepth = options.maxDepth ?? 4;
  const maxString = options.maxString ?? 400;
  const maxArray = options.maxArray ?? 25;
  const depth = options.depth ?? 0;

  if (depth > maxDepth) return "[truncated]";
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    return redactText(value, maxString);
  }
  if (Array.isArray(value)) {
    return value.slice(0, maxArray).map((item) => redactValue(item, { ...options, depth: depth + 1 }));
  }
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? REDACTED_VALUE
        : redactValue(nested, { ...options, depth: depth + 1 });
    }
    return output;
  }
  return undefined;
}

export function redactRecord(
  value: Record<string, unknown> | null | undefined,
  options: { maxDepth?: number; maxString?: number; maxArray?: number } = {}
): Record<string, unknown> {
  const sanitized = redactValue(value ?? {}, options);
  return sanitized && typeof sanitized === "object" && !Array.isArray(sanitized)
    ? (sanitized as Record<string, unknown>)
    : {};
}

export function goalExcerpt(goal: string): string {
  return redactText(goal, 240);
}
