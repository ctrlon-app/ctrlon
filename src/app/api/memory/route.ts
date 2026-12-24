import { getAuth, jsonError } from "@/lib/server/core";
import {
  isMissingTableError,
  MIGRATION_REQUIRED_MESSAGE,
} from "@/lib/server/route-utils";

const MAX_LIMIT = 200;

export async function GET(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const includeInactive = url.searchParams.get("include_inactive") === "true";
  const limitParam = url.searchParams.get("limit");
  let limit = 100;
  if (limitParam !== null) {
    const parsedLimit = Number(limitParam);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
      return jsonError("Ungültiger limit-Parameter.", 400);
    }
    limit = Math.min(parsedLimit, MAX_LIMIT);
  }

  let query = auth.supabase
    .from("mission_memory")
    .select("*")
    .eq("user_id", auth.user.id)
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (!includeInactive) {
    query = query.eq("is_active", true);
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("MEMORY LIST ERROR", error.code ?? "unknown");
    return jsonError("Mission Memory konnte nicht geladen werden.", 500);
  }

  return Response.json({ memories: data ?? [] });
}
