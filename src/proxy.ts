import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { safeNextPath } from "@/lib/safe-redirect";

export async function proxy(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const { pathname, search } = request.nextUrl;
  const isAppRoute = pathname === "/app" || pathname.startsWith("/app/");

  if (!supabaseUrl || !supabaseAnonKey) {
    if (isAppRoute) {
      return NextResponse.redirect(
        new URL("/login?error=auth_unavailable", request.url)
      );
    }
    return NextResponse.json(
      { error: "Authentifizierung derzeit nicht verfügbar." },
      { status: 503 }
    );
  }

  // Response frühzeitig erstellen, damit setAll Cookies darauf setzen kann.
  const supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        // Supabase erwartet, dass setAll Cookies auf die Response setzt.
        // nextResponse.cookies.setAll existiert nicht als Methode,
        // also jedes Cookie einzeln setzen.
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            supabaseResponse.cookies.set(name, value, options);
          });
        } catch {
          // Server Components können Cookies nur in Actions oder Route Handlern setzen.
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isAppRoute && !user) {
    const nextPath = safeNextPath(`${pathname}${search}`);
    const loginUrl = new URL("/login", request.url);
    if (nextPath !== "/app") {
      loginUrl.searchParams.set("next", nextPath);
    }
    const redirectResponse = NextResponse.redirect(loginUrl);
    // Cookies von der vorherigen Response auf das Redirect übertragen.
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      redirectResponse.cookies.set(cookie);
    });
    return redirectResponse;
  }

  // Nach erfolgreichem Login/Check: Supabase-Response mit gegebenenfalls
  // aktualisierten Cookies zurückliefern.
  return supabaseResponse;
};

export const config = {
  matcher: ["/app/:path*", "/api/chat"],
};
