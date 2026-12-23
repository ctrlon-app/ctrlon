import {
  checkMissionMutationRateLimit,
  getAdminClient,
  getMissionAuth,
  getMissionForUser,
  jsonError,
  writeAuditEvent,
} from "@/lib/missions/server";
import { missionIdSchema } from "@/lib/missions/schemas";
import { canTransition } from "@/lib/missions/state-machine";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getMissionAuth();
  if (!auth.ok) return auth.response;

  const rate = await checkMissionMutationRateLimit(auth.user.id);
  if (!rate.allowed) {
    return jsonError(
      "Du hast zu viele Anfragen in kurzer Zeit gesendet. Bitte warte kurz.",
      429,
      { headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Missionen sind derzeit nicht verfügbar.", 503);
  }

  const { id } = await params;
  if (!missionIdSchema.safeParse(id).success) {
    return jsonError("Ungültige Mission.", 400);
  }

  const mission = await getMissionForUser(auth.supabase, id, auth.user.id);
  if (!mission) {
    return jsonError("Mission nicht gefunden.", 404);
  }

  if (mission.status !== "awaiting_confirmation") {
    return jsonError(
      "Nur ein Plan im Status 'Bestätigung ausstehend' kann bestätigt werden.",
      409
    );
  }

  if (!canTransition(mission.status, "running")) {
    return jsonError("Statusübergang ist nicht erlaubt.", 409);
  }

  const { count, error: countError } = await auth.supabase
    .from("mission_steps")
    .select("id", { count: "exact", head: true })
    .eq("mission_id", mission.id)
    .eq("user_id", auth.user.id)
    .eq("plan_version", mission.active_plan_version);

  if (countError) {
    console.error("PLAN COUNT ERROR", countError.code ?? "unknown");
    return jsonError("Plan konnte nicht geprüft werden.", 500);
  }

  if (!count) {
    return jsonError("Es ist kein Plan zum Bestätigen vorhanden.", 409);
  }

  const { data: updatedMission, error: updateError } = await auth.supabase
    .from("missions")
    .update({ status: "running" })
    .eq("id", mission.id)
    .eq("user_id", auth.user.id)
    .eq("status", "awaiting_confirmation")
    .select()
    .single();

  if (updateError || !updatedMission) {
    console.error("MISSION CONFIRM ERROR", updateError?.code ?? "unknown");
    return jsonError("Mission konnte nicht bestätigt werden.", 500);
  }

  const auditOk = await writeAuditEvent(admin, {
    userId: auth.user.id,
    missionId: mission.id,
    actor: "user",
    eventType: "mission.confirmed",
    payload: {
      plan_version: mission.active_plan_version,
      step_count: count,
    },
  });

  if (!auditOk) {
    await auth.supabase
      .from("missions")
      .update({ status: "awaiting_confirmation" })
      .eq("id", mission.id)
      .eq("user_id", auth.user.id);
    return jsonError("Bestätigung konnte nicht protokolliert werden.", 500);
  }

  return Response.json({ mission: updatedMission });
}
