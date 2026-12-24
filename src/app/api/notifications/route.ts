import { notificationPatchSchema } from "@/lib/ai/schemas";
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

  const [listRes, countRes] = await Promise.all([
    auth.supabase
      .from("notifications")
      .select("id, mission_id, approval_id, kind, title, body, read_at, created_at")
      .eq("user_id", auth.user.id)
      .order("created_at", { ascending: false })
      .limit(50),
    auth.supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", auth.user.id)
      .is("read_at", null),
  ]);

  if (listRes.error) {
    if (isMissingTableError(listRes.error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("NOTIFICATIONS LIST ERROR", listRes.error.code ?? "unknown");
    return jsonError("Benachrichtigungen konnten nicht geladen werden.", 500);
  }
  if (countRes.error && !isMissingTableError(countRes.error)) {
    console.error("NOTIFICATIONS COUNT ERROR", countRes.error.code ?? "unknown");
  }

  return Response.json({
    notifications: listRes.data ?? [],
    unread_count: countRes.count ?? 0,
  });
}

export async function PATCH(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = notificationPatchSchema.safeParse(body.data ?? {});
  if (!parsed.success) {
    return jsonError("Ungültige Anfrage.", 400);
  }

  let query = auth.supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", auth.user.id)
    .is("read_at", null)
    .select("id");

  if (parsed.data.id) {
    query = query.eq("id", parsed.data.id);
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("NOTIFICATIONS UPDATE ERROR", error.code ?? "unknown");
    return jsonError("Benachrichtigungen konnten nicht aktualisiert werden.", 500);
  }

  return Response.json({ ok: true, updated: data?.length ?? 0 });
}
