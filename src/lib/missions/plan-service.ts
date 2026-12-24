import type { SupabaseClient } from "@supabase/supabase-js";
import { evaluateActionPolicy } from "@/lib/missions/action-control";
import { resolveEffectiveCostMode } from "@/lib/ai/pricing";
import { applyMissionSafetyGuards } from "@/lib/missions/policy-guard";
import {
  loadActivePoliciesDetailed,
  loadAutonomyLevel,
  writeAuditEvent,
} from "@/lib/missions/server";
import type { MissionRow, MissionStepRow } from "@/lib/missions/rows";
import { buildStoredStepInput } from "@/lib/missions/step-input";
import { validateDependencies } from "@/lib/missions/scheduler";
import { canTransition } from "@/lib/missions/state-machine";
import type { ActionType } from "@/lib/missions/types";
import type { AppSupabaseClient } from "@/lib/server/core";
import {
  isMissingFunctionError,
  MIGRATION_REQUIRED_MESSAGE,
} from "@/lib/server/route-utils";

export interface PlanStepInput {
  step_order: number;
  title: string;
  action_type: ActionType;
  model_slug?: string | null;
  capability_id?: string | null;
  estimated_cost_eur?: number;
  requires_document_permission?: boolean;
  input_json?: Record<string, unknown>;
}

export type SavePlanResult =
  | {
      ok: true;
      mission: MissionRow;
      steps: MissionStepRow[];
      planVersion: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
      extra?: Record<string, unknown>;
    };

export async function savePlanForMission(input: {
  supabase: AppSupabaseClient;
  admin: SupabaseClient;
  userId: string;
  mission: MissionRow;
  steps: PlanStepInput[];
}): Promise<SavePlanResult> {
  const { supabase, admin, userId, mission } = input;

  const canSavePlan =
    mission.status === "draft" ||
    mission.status === "planning" ||
    mission.status === "awaiting_confirmation";
  if (!canSavePlan) {
    return {
      ok: false,
      status: 409,
      error: "In diesem Status kann kein Plan gespeichert werden.",
    };
  }

  const targetStatus = "awaiting_confirmation" as const;
  const pathIsValid =
    (mission.status === "draft" &&
      canTransition("draft", "planning") &&
      canTransition("planning", targetStatus)) ||
    (mission.status === "planning" &&
      canTransition("planning", targetStatus)) ||
    (mission.status === "awaiting_confirmation" &&
      canTransition("awaiting_confirmation", "planning") &&
      canTransition("planning", targetStatus));
  if (!pathIsValid) {
    return {
      ok: false,
      status: 409,
      error: "Statusübergang für den Plan ist nicht erlaubt.",
    };
  }

  const policiesResult = await loadActivePoliciesDetailed(supabase, userId);
  if (!policiesResult.ok) {
    return {
      ok: false,
      status: policiesResult.missingMigration ? 503 : 500,
      error: policiesResult.missingMigration
        ? MIGRATION_REQUIRED_MESSAGE
        : "Regeln konnten nicht geladen werden.",
    };
  }
  const policies = policiesResult.policies;
  const autonomyLevel = await loadAutonomyLevel(supabase, userId);

  const steps = [...input.steps].sort((a, b) => a.step_order - b.step_order);

  const dependencyErrors = validateDependencies(
    steps.map((step) => ({
      step_order: step.step_order,
      input_json: step.input_json ?? null,
    }))
  );
  if (dependencyErrors.length > 0) {
    return {
      ok: false,
      status: 422,
      error: "Der Plan enthält ungültige oder zyklische Abhängigkeiten.",
      extra: { dependencies: dependencyErrors },
    };
  }

  const evaluated = steps.map((step) => {
    const evaluationInput = {
      actionType: step.action_type,
      autonomyLevel,
      costMode: resolveEffectiveCostMode(mission.cost_mode, process.env),
      estimatedCostEur: step.estimated_cost_eur ?? 0,
      hasExplicitApproval: false,
      hasDocumentPermission: step.requires_document_permission ?? false,
      usesExternalModel: Boolean(step.model_slug),
      policies,
    };
    const decision = applyMissionSafetyGuards(
      evaluationInput,
      evaluateActionPolicy(evaluationInput)
    );
    return { step, decision };
  });

  const blocked = evaluated.filter(
    (item) => !item.decision.allowed && item.decision.blockedByPolicy
  );
  if (blocked.length > 0) {
    return {
      ok: false,
      status: 422,
      error: "Der Plan enthält durch aktive Regeln blockierte Schritte.",
      extra: {
        blocked: blocked.map((item) => ({
          step_order: item.step.step_order,
          reason: item.decision.reason,
        })),
      },
    };
  }

  const evaluatedRows = evaluated.map(({ step, decision }) => ({
    mission_id: mission.id,
    user_id: userId,
    step_order: step.step_order,
    title: step.title,
    action_type: step.action_type,
    risk_level: decision.riskLevel,
    status: "pending" as const,
    capability_id: step.capability_id ?? null,
    model_slug: step.model_slug ?? null,
    input_json: buildStoredStepInput(
      step.input_json,
      step.estimated_cost_eur ?? 0,
      step.requires_document_permission ?? false
    ),
  }));

  // Bevorzugt: transaktionale Speicherung inkl. Audit über eine DB-Funktion.
  const { data: rpcData, error: rpcError } = await admin.rpc("ctrlon_save_plan", {
    p_mission_id: mission.id,
    p_user_id: userId,
    p_target_status: targetStatus,
    p_steps: evaluatedRows.map((row) => ({
      step_order: row.step_order,
      title: row.title,
      action_type: row.action_type,
      risk_level: row.risk_level,
      capability_id: row.capability_id,
      model_slug: row.model_slug,
      input_json: row.input_json,
    })),
  });

  if (!rpcError && rpcData && typeof rpcData === "object") {
    const result = rpcData as {
      ok?: boolean;
      code?: string;
      plan_version?: number;
      mission?: MissionRow;
      steps?: MissionStepRow[];
    };
    if (result.ok === true && result.mission) {
      return {
        ok: true,
        mission: result.mission,
        steps: result.steps ?? [],
        planVersion: Number(result.plan_version ?? 1),
      };
    }
    switch (result.code) {
      case "not_found":
        return { ok: false, status: 404, error: "Mission nicht gefunden." };
      case "invalid_status":
        return {
          ok: false,
          status: 409,
          error: "In diesem Status kann kein Plan gespeichert werden.",
        };
      case "invalid_steps":
        return {
          ok: false,
          status: 422,
          error: "Der Plan enthält ungültige Schritte.",
        };
      default:
        console.error("PLAN SAVE RPC ERROR", result.code ?? "unknown");
        return {
          ok: false,
          status: 500,
          error: "Plan konnte nicht gespeichert werden.",
        };
    }
  }

  if (rpcError && !isMissingFunctionError(rpcError)) {
    console.error("PLAN SAVE RPC ERROR", rpcError.code ?? "unknown");
    return {
      ok: false,
      status: 500,
      error: "Plan konnte nicht gespeichert werden.",
    };
  }

  // Fallback für Umgebungen ohne angewendete Produktionskern-Migration.
  const { data: latestStep, error: latestStepError } = await supabase
    .from("mission_steps")
    .select("plan_version")
    .eq("mission_id", mission.id)
    .eq("user_id", userId)
    .order("plan_version", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestStepError) {
    console.error("PLAN VERSION LOAD ERROR", latestStepError.code ?? "unknown");
    return {
      ok: false,
      status: 500,
      error: "Plan konnte nicht gespeichert werden.",
    };
  }

  const newPlanVersion = latestStep ? Number(latestStep.plan_version) + 1 : 1;

  const rows = evaluatedRows.map((row) => ({
    ...row,
    plan_version: newPlanVersion,
  }));

  const { data: insertedSteps, error: insertError } = await supabase
    .from("mission_steps")
    .insert(rows)
    .select();

  if (insertError || !insertedSteps) {
    console.error("PLAN STEPS INSERT ERROR", insertError?.code ?? "unknown");
    return {
      ok: false,
      status: 500,
      error: "Plan konnte nicht gespeichert werden.",
    };
  }

  const { data: updatedMission, error: updateError } = await supabase
    .from("missions")
    .update({
      status: targetStatus,
      active_plan_version: newPlanVersion,
    })
    .eq("id", mission.id)
    .eq("user_id", userId)
    .select()
    .single();

  if (updateError || !updatedMission) {
    console.error("PLAN MISSION UPDATE ERROR", updateError?.code ?? "unknown");
    await supabase
      .from("mission_steps")
      .delete()
      .eq("mission_id", mission.id)
      .eq("plan_version", newPlanVersion)
      .eq("user_id", userId);
    return {
      ok: false,
      status: 500,
      error: "Plan konnte nicht gespeichert werden.",
    };
  }

  const auditOk = await writeAuditEvent(admin, {
    userId,
    missionId: mission.id,
    actor: "user",
    eventType: "mission.plan_saved",
    payload: {
      plan_version: newPlanVersion,
      step_count: rows.length,
      steps: rows.map((row) => ({
        step_order: row.step_order,
        action_type: row.action_type,
        risk_level: row.risk_level,
      })),
    },
  });

  if (!auditOk) {
    await supabase
      .from("mission_steps")
      .delete()
      .eq("mission_id", mission.id)
      .eq("plan_version", newPlanVersion)
      .eq("user_id", userId);
    await supabase
      .from("missions")
      .update({
        status: mission.status,
        active_plan_version: mission.active_plan_version,
      })
      .eq("id", mission.id)
      .eq("user_id", userId);
    return {
      ok: false,
      status: 500,
      error: "Plan konnte nicht protokolliert werden.",
    };
  }

  return {
    ok: true,
    mission: updatedMission as MissionRow,
    steps: insertedSteps as MissionStepRow[],
    planVersion: newPlanVersion,
  };
}
