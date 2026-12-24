const DEFAULT_REDIRECT = "/app";

/**
 * Nur für die Pfadvalidierung: fester, nicht erreichbarer Basis-Origin.
 * Verhindert, dass ein manipuliertes `next` den Host bestimmt.
 */
const INTERNAL_BASE = "https://ctrlon.invalid";

/**
 * Erlaubt ausschließlich relative Zielpfade auf demselben Origin.
 *
 * Blockiert:
 * - absolute URLs (`https://evil.com`, `javascript:...`)
 * - protokollrelative Pfade (`//evil.com`)
 * - Backslash-Varianten (`/\evil.com`), die Browser wie `/` behandeln
 * - Steuerzeichen (CR/LF/Tab/NUL) für Header-/Redirect-Injection
 *
 * Rückgabe ist immer ein Pfad, der mit genau einem `/` beginnt.
 */
export function safeNextPath(value: string | null | undefined): string {
  if (!value) return DEFAULT_REDIRECT;
  if (!value.startsWith("/")) return DEFAULT_REDIRECT;
  if (value.startsWith("//") || value.includes("\\")) return DEFAULT_REDIRECT;
  if (/[\u0000-\u001f\u007f]/.test(value)) return DEFAULT_REDIRECT;

  try {
    const target = new URL(value, INTERNAL_BASE);

    // Der Host darf durch `next` niemals wechseln.
    if (target.origin !== INTERNAL_BASE) return DEFAULT_REDIRECT;

    const path = `${target.pathname}${target.search}${target.hash}`;

    // Nach der URL-Normalisierung erneut prüfen (z. B. `/..//evil.com`).
    if (!path.startsWith("/") || path.startsWith("//")) return DEFAULT_REDIRECT;

    return path;
  } catch {
    return DEFAULT_REDIRECT;
  }
}
