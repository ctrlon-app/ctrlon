import {
  checkMissionMutationRateLimit,
  getAdminClient,
  getMissionAuth,
  getMissionForUser,
  jsonError,
  writeAuditEvent,
} from "@/lib/missions/server";
import {
  approvalDecisionSchema,
  missionIdSchema,
} from "@/lib/missions/schemas";
import type { ApprovalRow, MissionStepRow } from "@/lib/missions/rows";
import { canTransition, isTerminalStatus } from "@/lib/missions/state-machine";

const ALLOWED_DECISION_MISSION_STATUSES = new Set([
  "running",
  "awaiting_approval",
  "paused",
]);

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
    return jsonError("Ungültige Freigabe.", 400);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Ungültige Anfrage.", 400);
  }

  const parsed = approvalDecisionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError("Ungültige Freigabe-Entscheidung.", 400);
  }

  const { decision } = parsed.data;

  const { data: approvalData, error: approvalError } = await auth.supabase
    .from("approvals")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (approvalError) {
    console.error("APPROVAL LOAD ERROR", approvalError.code ?? "unknown");
    return jsonError("Freigabe konnte nicht geladen werden.", 500);
  }

  const approval = (approvalData as ApprovalRow | null) ?? null;
  if (!approval) {
    return jsonError("Freigabe nicht gefunden.", 404);
  }

  if (approval.status !== "pending") {
    return jsonError("Diese Freigabe wurde bereits entschieden.", 409);
  }

  const now = new Date().toISOString();

  if (new Date(approval.expires_at).getTime() <= Date.now()) {
    const { error: expireError } = await admin
      .from("approvals")
      .update({ status: "expired", decided_at: now })
      .eq("id", approval.id)
      .eq("user_id", auth.user.id)
      .eq("status", "pending");

    if (expireError) {
      console.error("APPROVAL EXPIRE ERROR", expireError.code ?? "unknown");
    }

    await writeAuditEvent(admin, {
      userId: auth.user.id,
      missionId: approval.mission_id,
      stepId: approval.step_id,
      actor: "system",
      eventType: "approval.expired",
      payload: {
        approval_id: approval.id,
        action_type: approval.action_type,
      },
    });

    return jsonError("Diese Freigabe ist abgelaufen.", 409);
  }

  const mission = await getMissionForUser(
    auth.supabase,
    approval.mission_id,
    auth.user.id
  );
  if (!mission) {
    return jsonError("Mission nicht gefunden.", 404);
  }

  if (
    isTerminalStatus(mission.status) ||
    !ALLOWED_DECISION_MISSION_STATUSES.has(mission.status)
  ) {
    return jsonError(
      "Die Mission ist nicht mehr aktiv. Freigaben können nicht entschieden werden.",
      409
    );
  }

  let step: MissionStepRow | null = null;
  if (approval.step_id) {
    const { data: stepData, error: stepError } = await auth.supabase
      .from("mission_steps")
      .select("*")
      .eq("id", approval.step_id)
      .eq("mission_id", approval.mission_id)
      .eq("user_id", auth.user.id)
      .maybeSingle();

    if (stepError) {
      console.error("APPROVAL STEP LOAD ERROR", stepError.code ?? "unknown");
      return jsonError("Schritt konnte nicht geladen werden.", 500);
    }

    step = (stepData as MissionStepRow | null) ?? null;
    if (!step) {
      return jsonError("Schritt nicht gefunden.", 404);
    }
  }

  const { data: updatedApproval, error: updateApprovalError } = await admin
    .from("approvals")
    .update({ status: decision, decided_at: now })
    .eq("id", approval.id)
    .eq("user_id", auth.user.id)
    .eq("status", "pending")
    .select()
    .maybeSingle();

  if (updateApprovalError || !updatedApproval) {
    console.error(
      "APPROVAL DECISION ERROR",
      updateApprovalError?.code ?? "unknown"
    );
    return jsonError("Freigabe konnte nicht entschieden werden.", 409);
  }

  const newStepStatus = decision === "approved" ? "pending" : "skipped";
  let stepUpdated = false;

  if (step) {
    const { data: updatedSteps, error: stepUpdateError } = await admin
      .from("mission_steps")
      .update({ status: newStepStatus })
      .eq("id", step.id)
      .eq("mission_id", mission.id)
      .eq("user_id", auth.user.id)
      .eq("status", "awaiting_approval")
      .select("id");

    if (stepUpdateError || !updatedSteps || updatedSteps.length === 0) {
      console.error(
        "APPROVAL STEP UPDATE ERROR",
        stepUpdateError?.code ?? "unknown"
      );
      await admin
        .from("approvals")
        .update({ status: "pending", decided_at: null })
        .eq("id", approval.id)
        .eq("user_id", auth.user.id);
      return jsonError("Schritt konnte nicht aktualisiert werden.", 409);
    }

    stepUpdated = true;
  }

  let missionResumed = false;

  const adminClient = admin;
  const approvalId = approval.id;
  const userId = auth.user.id;
  const missionId = mission.id;
  const stepId = step?.id ?? null;

  const rollbackDecision = async () => {
    await adminClient
      .from("approvals")
      .update({ status: "pending", decided_at: null })
      .eq("id", approvalId)
      .eq("user_id", userId);

    if (stepId && stepUpdated) {
      await adminClient
        .from("mission_steps")
        .update({ status: "awaiting_approval" })
        .eq("id", stepId)
        .eq("mission_id", missionId)
        .eq("user_id", userId);
    }

    if (missionResumed) {
      await adminClient
        .from("missions")
        .update({ status: "awaiting_approval" })
        .eq("id", missionId)
        .eq("user_id", userId);
    }
  };

  if (mission.status === "awaiting_approval") {
    const { count, error: countError } = await admin
      .from("approvals")
      .select("id", { count: "exact", head: true })
      .eq("mission_id", mission.id)
      .eq("user_id", auth.user.id)
      .eq("status", "pending");

    if (countError) {
      console.error("APPROVAL COUNT ERROR", countError.code ?? "unknown");
      await rollbackDecision();
      return jsonError("Mission konnte nicht fortgesetzt werden.", 500);
    }

    if ((count ?? 0) === 0 && canTransition("awaiting_approval", "running")) {
      const { data: resumed, error: resumeError } = await admin
        .from("missions")
        .update({ status: "running" })
        .eq("id", mission.id)
        .eq("user_id", auth.user.id)
        .eq("status", "awaiting_approval")
        .select("id");

      if (resumeError || !resumed || resumed.length === 0) {
        console.error("MISSION RESUME ERROR", resumeError?.code ?? "unknown");
        await rollbackDecision();
        return jsonError("Mission konnte nicht fortgesetzt werden.", 500);
      }

      missionResumed = true;
    }
  }

  const auditOk = await writeAuditEvent(admin, {
    userId: auth.user.id,
    missionId: mission.id,
    stepId: approval.step_id,
    actor: "user",
    eventType: decision === "approved" ? "approval.approved" : "approval.denied",
    payload: {
      approval_id: approval.id,
      action_type: approval.action_type,
      risk_level: approval.risk_level,
      decision,
    },
  });

  if (!auditOk) {
    // Rollback der Entscheidung, damit keine unprotokollierte Freigabe gilt.
    await rollbackDecision();
    return jsonError("Entscheidung konnte nicht protokolliert werden.", 500);
  }

  return Response.json({
    approval: updatedApproval,
    stepStatus: step ? newStepStatus : null,
    missionStatus: missionResumed ? "running" : mission.status,
  });
}
