import {
  checkMissionMutationRateLimit,
  getAdminClient,
  getMissionAuth,
  getMissionForUser,
  jsonError,
  writeAuditEvent,
} from "@/lib/missions/server";
import {
  missionIdSchema,
  missionTransitionSchema,
} from "@/lib/missions/schemas";
import { canTransition, isTerminalStatus } from "@/lib/missions/state-machine";

export async function POST(
  request: Request,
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

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Ungültige Anfrage.", 400);
  }

  const parsed = missionTransitionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError("Ungültiger Zielstatus.", 400);
  }

  const target = parsed.data.status;

  const mission = await getMissionForUser(auth.supabase, id, auth.user.id);
  if (!mission) {
    return jsonError("Mission nicht gefunden.", 404);
  }

  if (isTerminalStatus(mission.status)) {
    return jsonError("Eine abgeschlossene Mission kann nicht geändert werden.", 409);
  }

  if (!canTransition(mission.status, target)) {
    return jsonError("Statusübergang ist nicht erlaubt.", 409);
  }

  // Fortsetzen ist nur aus dem pausierten Zustand erlaubt,
  // damit die Plan-Bestätigung nicht umgangen werden kann.
  if (target === "running" && mission.status !== "paused") {
    return jsonError("Fortsetzen ist nur aus dem pausierten Zustand erlaubt.", 409);
  }

  if (
    target === "paused" &&
    mission.status !== "running" &&
    mission.status !== "awaiting_approval"
  ) {
    return jsonError("Pausieren ist in diesem Status nicht erlaubt.", 409);
  }

  const { data: updatedMission, error: updateError } = await auth.supabase
    .from("missions")
    .update({ status: target })
    .eq("id", mission.id)
    .eq("user_id", auth.user.id)
    .eq("status", mission.status)
    .select()
    .single();

  if (updateError || !updatedMission) {
    console.error("MISSION TRANSITION ERROR", updateError?.code ?? "unknown");
    return jsonError("Status konnte nicht geändert werden.", 500);
  }

  const adminClient = admin;
  const missionId = mission.id;
  const userId = auth.user.id;
  const previousStatus = mission.status;

  let cancelledSteps: Array<{ id: string; status: string }> = [];
  let expiredApprovalIds: string[] = [];
  let expiredApprovals = 0;

  const restoreMissionStatus = async () => {
    const { error: restoreError } = await adminClient
      .from("missions")
      .update({ status: previousStatus })
      .eq("id", missionId)
      .eq("user_id", userId)
      .eq("status", target);

    if (restoreError) {
      console.error(
        "MISSION TRANSITION ROLLBACK ERROR",
        restoreError.code ?? "unknown"
      );
    }
  };

  const rollbackCancelSideEffects = async () => {
    for (const step of cancelledSteps) {
      const { error: stepRestoreError } = await adminClient
        .from("mission_steps")
        .update({ status: step.status })
        .eq("id", step.id)
        .eq("mission_id", missionId)
        .eq("user_id", userId)
        .eq("status", "cancelled");

      if (stepRestoreError) {
        console.error(
          "MISSION CANCEL STEP ROLLBACK ERROR",
          stepRestoreError.code ?? "unknown"
        );
      }
    }

    if (expiredApprovalIds.length > 0) {
      const { error: approvalRestoreError } = await adminClient
        .from("approvals")
        .update({ status: "pending", decided_at: null })
        .in("id", expiredApprovalIds)
        .eq("mission_id", missionId)
        .eq("user_id", userId);

      if (approvalRestoreError) {
        console.error(
          "MISSION CANCEL APPROVAL ROLLBACK ERROR",
          approvalRestoreError.code ?? "unknown"
        );
      }
    }
  };

  if (target === "cancelled") {
    const now = new Date().toISOString();

    const { data: stepsToCancel, error: stepsLoadError } = await auth.supabase
      .from("mission_steps")
      .select("id, status")
      .eq("mission_id", missionId)
      .eq("user_id", userId)
      .in("status", ["pending", "awaiting_approval", "running"]);

    if (stepsLoadError) {
      console.error(
        "MISSION CANCEL STEPS LOAD ERROR",
        stepsLoadError.code ?? "unknown"
      );
      await restoreMissionStatus();
      return jsonError("Mission konnte nicht abgebrochen werden.", 500);
    }

    cancelledSteps = (stepsToCancel ?? []) as Array<{
      id: string;
      status: string;
    }>;

    const { error: stepsError } = await auth.supabase
      .from("mission_steps")
      .update({ status: "cancelled" })
      .eq("mission_id", missionId)
      .eq("user_id", userId)
      .in("status", ["pending", "awaiting_approval", "running"]);

    if (stepsError) {
      console.error("MISSION CANCEL STEPS ERROR", stepsError.code ?? "unknown");
      await restoreMissionStatus();
      return jsonError("Mission konnte nicht abgebrochen werden.", 500);
    }

    const { data: expired, error: approvalsError } = await adminClient
      .from("approvals")
      .update({ status: "expired", decided_at: now })
      .eq("mission_id", missionId)
      .eq("user_id", userId)
      .eq("status", "pending")
      .select("id");

    if (approvalsError) {
      console.error(
        "MISSION CANCEL APPROVALS ERROR",
        approvalsError.code ?? "unknown"
      );
      await rollbackCancelSideEffects();
      await restoreMissionStatus();
      return jsonError("Mission konnte nicht abgebrochen werden.", 500);
    }

    expiredApprovalIds = (expired ?? []).map((row) => row.id as string);
    expiredApprovals = expiredApprovalIds.length;
  }

  const auditOk = await writeAuditEvent(adminClient, {
    userId,
    missionId,
    actor: "user",
    eventType: "mission.status_changed",
    payload: {
      from: previousStatus,
      to: target,
      expired_approvals: expiredApprovals,
    },
  });

  if (!auditOk) {
    console.error("MISSION TRANSITION AUDIT FAILED", missionId);
    if (target === "cancelled") {
      await rollbackCancelSideEffects();
    }
    await restoreMissionStatus();
    return jsonError("Statusänderung konnte nicht protokolliert werden.", 500);
  }

  return Response.json({ mission: updatedMission });
}
