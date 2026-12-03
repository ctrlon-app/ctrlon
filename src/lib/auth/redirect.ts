export const DEFAULT_POST_LOGIN_PATH = "/app";
export const POST_AUTH_NEXT_COOKIE = "ctrlon-auth-next";

const SAFE_REDIRECT_ORIGIN = "https://ctrlon.invalid";

/**
 * Keeps post-authentication navigation on this application. In particular,
 * backslashes are rejected because browsers normalize them as URL separators.
 */
export function getSafeNextPath(value: string | null | undefined) {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    value.includes("\u0000")
  ) {
    return DEFAULT_POST_LOGIN_PATH;
  }

  try {
    const url = new URL(value, SAFE_REDIRECT_ORIGIN);

    if (url.origin !== SAFE_REDIRECT_ORIGIN || !url.pathname.startsWith("/")) {
      return DEFAULT_POST_LOGIN_PATH;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return DEFAULT_POST_LOGIN_PATH;
  }
}

export function rememberPostAuthPath(nextPath: string) {
  if (typeof document === "undefined") return;

  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${POST_AUTH_NEXT_COOKIE}=${encodeURIComponent(getSafeNextPath(nextPath))}; Path=/auth/callback; Max-Age=600; SameSite=Lax${secure}`;
}

export function getAuthCallbackUrl(origin: string) {
  return new URL("/auth/callback", origin).toString();
}
