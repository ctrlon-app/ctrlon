import { updateProfileSchema } from "@/lib/ai/schemas";
import { getAuth, jsonError } from "@/lib/server/core";
import {
  checkRateLimit,
  isMissingTableError,
  MIGRATION_REQUIRED_MESSAGE,
  mutationRateLimit,
  readJsonBody,
} from "@/lib/server/route-utils";

export async function GET() {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const columns =
    "id, display_name, company, locale, timezone, autonomy_level, created_at, updated_at";
  const first = await auth.supabase
    .from("profiles")
    .select(columns)
    .eq("id", auth.user.id)
    .maybeSingle();
  let error = first.error;
  let profileData: unknown = first.data;

  // Fallback, falls die Autonomiestufe-Migration noch fehlt.
  if (error?.code === "42703") {
    const retry = await auth.supabase
      .from("profiles")
      .select("id, display_name, company, locale, timezone, created_at, updated_at")
      .eq("id", auth.user.id)
      .maybeSingle();
    profileData = retry.data;
    error = retry.error;
  }

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("PROFILE LOAD ERROR", error.code ?? "unknown");
    return jsonError("Profil konnte nicht geladen werden.", 500);
  }

  const profile = (profileData as Record<string, unknown> | null) ?? {
    id: auth.user.id,
    display_name: null,
    company: null,
    locale: "de",
    timezone: "Europe/Berlin",
    autonomy_level: "controlled",
  };

  return Response.json({ profile, email: auth.user.email ?? null });
}

export async function PATCH(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = updateProfileSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  const patch: Record<string, unknown> = { id: auth.user.id };
  if (parsed.data.display_name !== undefined) {
    patch.display_name = parsed.data.display_name;
  }
  if (parsed.data.company !== undefined) patch.company = parsed.data.company;
  if (parsed.data.locale !== undefined) patch.locale = parsed.data.locale;
  if (parsed.data.timezone !== undefined) {
    patch.timezone = parsed.data.timezone;
  }
  if (parsed.data.autonomy_level !== undefined) {
    patch.autonomy_level = parsed.data.autonomy_level;
  }

  if (Object.keys(patch).length <= 1) {
    return jsonError("Keine Änderungen angegeben.", 400);
  }

  const { data: updated, error } = await auth.supabase
    .from("profiles")
    .upsert(patch, { onConflict: "id" })
    .select(
      "id, display_name, company, locale, timezone, autonomy_level, created_at, updated_at"
    )
    .single();

  if (error || !updated) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    if (error?.code === "42703" && parsed.data.autonomy_level !== undefined) {
      return jsonError(
        "Die Autonomiestufe erfordert eine noch nicht angewendete Datenbank-Migration.",
        503
      );
    }
    console.error("PROFILE UPDATE ERROR", error?.code ?? "unknown");
    return jsonError("Profil konnte nicht gespeichert werden.", 500);
  }

  return Response.json({ profile: updated, email: auth.user.email ?? null });
}
