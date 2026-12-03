export const DEFAULT_POST_LOGIN_PATH = "/app";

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

export function getAuthCallbackUrl(origin: string, nextPath: string) {
  const callbackUrl = new URL("/auth/callback", origin);
  callbackUrl.searchParams.set("next", getSafeNextPath(nextPath));
  return callbackUrl.toString();
}
