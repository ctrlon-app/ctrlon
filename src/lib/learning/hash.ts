/**
 * Deterministische, plattformunabhängige Hilfsfunktionen für stabile
 * Strategie- und Evidenzschlüssel. Bewusst ohne Node-spezifische APIs, damit
 * die Funktionen auch in Unit-Tests und Edge-Kontexten nutzbar sind.
 */

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, nested]) => nested !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries
    .map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`)
    .join(",")}}`;
}

/** FNV-1a 32 Bit, zweifach mit unterschiedlichem Seed kombiniert → 16 Hex-Zeichen. */
export function hashText(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9dc5811c;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function hashObject(value: unknown): string {
  return hashText(stableStringify(value));
}

export function shortHash(value: unknown, length: number = 12): string {
  return hashObject(value).slice(0, Math.max(4, length));
}
