import { NextResponse, type NextRequest } from "next/server";
import { getSafeNextPath, POST_AUTH_NEXT_COOKIE } from "@/lib/auth/redirect";
import { createClient } from "@/lib/supabase/server";

function getCookieNextPath(request: NextRequest) {
  const value = request.cookies.get(POST_AUTH_NEXT_COOKIE)?.value;

  if (!value) return null;

  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function redirectWithoutNextCookie(url: URL) {
  const response = NextResponse.redirect(url);
  response.cookies.set(POST_AUTH_NEXT_COOKIE, "", {
    maxAge: 0,
    path: "/auth/callback",
  });
  return response;
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = getSafeNextPath(
    request.nextUrl.searchParams.get("next") ?? getCookieNextPath(request)
  );

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      return redirectWithoutNextCookie(new URL(next, request.nextUrl.origin));
    }
  }

  return redirectWithoutNextCookie(
    new URL("/anmelden?fehler=auth_callback", request.url)
  );
}
