import { evaluateActionPolicy } from "@/lib/missions/action-control";
import { resolveEffectiveCostMode } from "@/lib/ai/pricing";
import { applyMissionSafetyGuards } from "@/lib/missions/policy-guard";
import type { MissionRow, MissionStepRow } from "@/lib/missions/rows";
import {
  checkMissionMutationRateLimit,
  getAdminClient,
  getMissionAuth,
  getMissionForUser,
  jsonError,
  loadActivePolicies,
  writeAuditEvent,
} from "@/lib/missions/server";
import { missionIdSchema } from "@/lib/missions/schemas";
import { readStepCostAndPermission } from "@/lib/missions/step-input";
import { canTransition } from "@/lib/missions/state-machine";
import type { ActionType } from "@/lib/missions/types";

const APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string; stepId: string }> }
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

  const { id, stepId } = await params;
  if (
    !missionIdSchema.safeParse(id).success ||
    !missionIdSchema.safeParse(stepId).success
  ) {
    return jsonError("Ungültige Mission oder ungültiger Schritt.", 400);
  }

  const mission = await getMissionForUser(auth.supabase, id, auth.user.id);
  if (!mission) {
    return jsonError("Mission nicht gefunden.", 404);
  }

  if (mission.status !== "running" && mission.status !== "awaiting_approval") {
    return jsonError(
      "Freigaben können nur für laufende Missionen angefragt werden.",
      409
    );
  }

  const { data: stepData, error: stepError } = await auth.supabase
    .from("mission_steps")
    .select("*")
    .eq("id", stepId)
    .eq("mission_id", mission.id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (stepError) {
    console.error("STEP LOAD ERROR", stepError.code ?? "unknown");
    return jsonError("Schritt konnte nicht geladen werden.", 500);
  }

  const step = (stepData as MissionStepRow | null) ?? null;
  if (!step) {
    return jsonError("Schritt nicht gefunden.", 404);
  }

  if (step.status !== "pending") {
    return jsonError(
      "Für diesen Schritt kann derzeit keine Freigabe angefragt werden.",
      409
    );
  }

  const { data: existingApproval, error: existingError } = await auth.supabase
    .from("approvals")
    .select("id, status")
    .eq("step_id", step.id)
    .eq("mission_id", mission.id)
    .eq("user_id", auth.user.id)
    .in("status", ["pending", "approved"])
    .limit(1)
    .maybeSingle();

  if (existingError) {
    console.error("APPROVAL LOOKUP ERROR", existingError.code ?? "unknown");
    return jsonError("Freigabe konnte nicht geprüft werden.", 500);
  }

  if (existingApproval) {
    return jsonError(
      existingApproval.status === "approved"
        ? "Für diesen Schritt liegt bereits eine erteilte Freigabe vor."
        : "Für diesen Schritt liegt bereits eine offene Freigabe vor.",
      409
    );
  }

  const policies = await loadActivePolicies(auth.supabase, auth.user.id);
  if (!policies) {
    return jsonError("Regeln konnten nicht geladen werden.", 500);
  }

  const { estimatedCostEur, hasDocumentPermission } =
    readStepCostAndPermission(step.input_json);

  const evaluationInput = {
    actionType: step.action_type as ActionType,
    costMode: resolveEffectiveCostMode(mission.cost_mode, process.env),
    estimatedCostEur,
    hasExplicitApproval: false,
    hasDocumentPermission,
    usesExternalModel: Boolean(step.model_slug),
    policies,
  };
  const decision = applyMissionSafetyGuards(
    evaluationInput,
    evaluateActionPolicy(evaluationInput)
  );

  if (!decision.allowed && decision.blockedByPolicy) {
    return jsonError("Diese Aktion ist durch aktive Regeln blockiert.", 422, {
      extra: { reason: decision.reason },
    });
  }

  if (decision.allowed) {
    return jsonError("Für diesen Schritt ist keine Freigabe erforderlich.", 409, {
      extra: { requiresApproval: false },
    });
  }

  if (!decision.requiresApproval) {
    return jsonError("Diese Aktion kann nicht freigegeben werden.", 422, {
      extra: { reason: decision.reason },
    });
  }

  const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS).toISOString();

  const { data: approval, error: approvalError } = await admin
    .from("approvals")
    .insert({
      user_id: auth.user.id,
      mission_id: mission.id,
      step_id: step.id,
      action_type: step.action_type,
      risk_level: decision.riskLevel,
      reason: decision.reason,
      estimated_cost_eur: estimatedCostEur,
      status: "pending",
      expires_at: expiresAt,
    })
    .select()
    .single();

  if (approvalError || !approval) {
    console.error("APPROVAL CREATE ERROR", approvalError?.code ?? "unknown");
    return jsonError("Freigabe konnte nicht erstellt werden.", 500);
  }

  const { data: updatedStepRows, error: stepUpdateError } = await auth.supabase
    .from("mission_steps")
    .update({
      status: "awaiting_approval",
      risk_level: decision.riskLevel,
    })
    .eq("id", step.id)
    .eq("mission_id", mission.id)
    .eq("user_id", auth.user.id)
    .eq("status", "pending")
    .select();

  if (
    stepUpdateError ||
    !updatedStepRows ||
    updatedStepRows.length === 0
  ) {
    console.error(
      "STEP APPROVAL UPDATE ERROR",
      stepUpdateError?.code ?? "unknown"
    );
    await admin.from("approvals").delete().eq("id", approval.id);
    return jsonError("Schritt konnte nicht aktualisiert werden.", 409);
  }

  let updatedMission = mission as MissionRow;

  if (mission.status === "running") {
    if (!canTransition("running", "awaiting_approval")) {
      await admin.from("approvals").delete().eq("id", approval.id);
      await auth.supabase
        .from("mission_steps")
        .update({ status: "pending", risk_level: step.risk_level })
        .eq("id", step.id)
        .eq("user_id", auth.user.id);
      return jsonError("Statusübergang ist nicht erlaubt.", 409);
    }

    const { data: missionData, error: missionUpdateError } = await auth.supabase
      .from("missions")
      .update({ status: "awaiting_approval" })
      .eq("id", mission.id)
      .eq("user_id", auth.user.id)
      .eq("status", "running")
      .select()
      .single();

    if (missionUpdateError || !missionData) {
      console.error(
        "MISSION APPROVAL STATUS ERROR",
        missionUpdateError?.code ?? "unknown"
      );
      await admin.from("approvals").delete().eq("id", approval.id);
      await auth.supabase
        .from("mission_steps")
        .update({ status: "pending", risk_level: step.risk_level })
        .eq("id", step.id)
        .eq("user_id", auth.user.id);
      return jsonError("Mission konnte nicht aktualisiert werden.", 500);
    }

    updatedMission = missionData as MissionRow;
  }

  const auditOk = await writeAuditEvent(admin, {
    userId: auth.user.id,
    missionId: mission.id,
    stepId: step.id,
    actor: "system",
    eventType: "approval.requested",
    payload: {
      approval_id: approval.id,
      action_type: step.action_type,
      risk_level: decision.riskLevel,
      estimated_cost_eur: estimatedCostEur,
      expires_at: expiresAt,
    },
  });

  if (!auditOk) {
    // Rollback, damit keine unprotokollierte Freigabe bestehen bleibt.
    await admin.from("approvals").delete().eq("id", approval.id);
    await auth.supabase
      .from("mission_steps")
      .update({ status: "pending", risk_level: step.risk_level })
      .eq("id", step.id)
      .eq("user_id", auth.user.id);

    const { count: remainingPending, error: remainingError } = await admin
      .from("approvals")
      .select("id", { count: "exact", head: true })
      .eq("mission_id", mission.id)
      .eq("user_id", auth.user.id)
      .eq("status", "pending");

    if (
      !remainingError &&
      (remainingPending ?? 0) === 0 &&
      canTransition("awaiting_approval", "running")
    ) {
      await auth.supabase
        .from("missions")
        .update({ status: "running" })
        .eq("id", mission.id)
        .eq("user_id", auth.user.id)
        .eq("status", "awaiting_approval");
    }

    return jsonError("Freigabe konnte nicht protokolliert werden.", 500);
  }

  return Response.json(
    {
      approval,
      mission: updatedMission,
      step: updatedStepRows[0],
    },
    { status: 201 }
  );
}
