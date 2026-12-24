type LogLevel = "debug" | "info" | "warn" | "error";

const SENSITIVE_KEY_PATTERN =
  /(secret|token|password|passwd|api[_-]?key|authorization|cookie|service[_-]?role|private[_-]?key)/i;

const REDACTED = "[redacted]";

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > 4) return "[truncated]";
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const entry: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      entry[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? REDACTED
        : sanitizeValue(nested, depth + 1);
    }
    return entry;
  }
  return undefined;
}

/**
 * Schreibt eine strukturierte JSON-Logzeile. Sensible Schlüssel werden
 * redigiert; die Funktion wirft nie, damit Logging nie einen Request abbricht.
 */
export function logEvent(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown> = {}
): void {
  try {
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      event,
      ...(sanitizeValue(fields, 0) as Record<string, unknown>),
    });
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  } catch {
    // Logging darf niemals einen Request abbrechen.
  }
}

export function logError(
  event: string,
  fields: Record<string, unknown> = {}
): void {
  logEvent("error", event, fields);
}

export function logWarn(
  event: string,
  fields: Record<string, unknown> = {}
): void {
  logEvent("warn", event, fields);
}

export function logInfo(
  event: string,
  fields: Record<string, unknown> = {}
): void {
  logEvent("info", event, fields);
}
