import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppSupabaseClient } from "@/lib/server/core";
import { writeAuditEvent } from "@/lib/server/core";
import { getProviderSecret } from "@/lib/server/provider-secrets";
import { loadActivePoliciesDetailed, loadAutonomyLevel } from "./server";
import { evaluateActionPolicy, evaluateMissionBudget } from "./action-control";
import { applyMissionSafetyGuards } from "./policy-guard";
import { readStepCostAndPermission } from "./step-input";
import { buildExecutionWaves, type SchedulableStep } from "./scheduler";
import type { ApprovalRow, MissionRow, MissionStepRow } from "./rows";
import type { ActionType, MissionStatus, RiskLevel } from "./types";
import { resolveModelBySlug } from "@/lib/ai/catalog";
import { routeModel } from "@/lib/ai/router";
import { callModel } from "@/lib/ai/gateway";
import { getProviderForModel } from "@/lib/ai/providers";
import { buildTaskSpec, buildUserPrompt } from "@/lib/ai/task-spec";
import { getAgentByKey, selectAgentForStep } from "@/lib/ai/agents";
import { listTools, selectToolForAction } from "@/lib/ai/tools";
import { createRunLogger } from "@/lib/ai/run-log";
import { estimateMaxCostEur, resolveEffectiveCostMode } from "@/lib/ai/pricing";
import {
  buildKnowledgeContext,
  searchKnowledge,
} from "@/lib/optimizer/knowledge";
import {
  buildMemoryContext,
  selectRelevantMemories,
} from "@/lib/optimizer/memory";
import {
  loadKnowledgeItems,
  loadMemories,
  loadUserAIContext,
  type UserAIContext,
} from "@/lib/server/context";
import { evaluateAndRecordOutcome } from "@/lib/optimizer/service";
import {
  isMissingTableError,
  MIGRATION_REQUIRED_MESSAGE,
} from "@/lib/server/route-utils";
import { createNotification } from "./notifications";
import { sendEmail } from "@/lib/integrations/email";

const APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const RETRYABLE_MODEL_ERRORS: ReadonlySet<string> = new Set([
  "provider_error",
  "timeout",
  "invalid_response",
]);
const PARALLEL_SAFE_ACTIONS: ReadonlySet<ActionType> = new Set([
  "analyze",
  "plan",
  "select_model",
  "generate_result",
]);
const MODEL_ACTIONS: ReadonlySet<ActionType> = new Set([
  "analyze",
  "plan",
  "select_model",
  "generate_result",
  "read_document",
]);

export interface ExecuteMissionSuccess {
  ok: true;
  missionStatus: MissionStatus;
  executedSteps: number;
  completedSteps: number;
  failedStepIds: string[];
  skippedStepIds: string[];
  awaitingApprovalStepIds: string[];
  runId: string | null;
  message: string;
  evaluation?: {
    quality_score: number;
    passed_checks: boolean;
    memoryId: string | null;
    memoryAction: string | null;
    learningOutcomeId?: string | null;
    learningRevision?: number | null;
    learningStrategyKey?: string | null;
  };
}

export interface ExecuteMissionFailure {
  ok: false;
  status: number;
  error: string;
  extra?: Record<string, unknown>;
}

export type ExecuteMissionResult =
  | ExecuteMissionSuccess
  | ExecuteMissionFailure;

type StepOutcome =
  | "completed"
  | "failed"
  | "skipped"
  | "awaiting_approval";

type StepErrorPayload = {
  code: string;
  message: string;
  [key: string]: unknown;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function updateMissionStatus(
  supabase: AppSupabaseClient,
  missionId: string,
  userId: string,
  fromStatuses: MissionStatus[],
  toStatus: MissionStatus
): Promise<boolean> {
  const { data, error } = await supabase
    .from("missions")
    .update({ status: toStatus })
    .eq("id", missionId)
    .eq("user_id", userId)
    .in("status", fromStatuses)
    .select("id");

  if (error) {
    console.error("MISSION STATUS UPDATE ERROR", error.code ?? "unknown");
    return false;
  }
  return (data?.length ?? 0) > 0;
}

/**
 * Führt eine bestätigte Mission schrittweise und abhängigkeitsbasiert aus.
 *
 * Sicherheitsgarantien:
 * - Jeder Schritt wird vor Ausführung erneut gegen Action Control + Policies geprüft.
 * - Kritische Aktionen werden niemals ohne bestätigten Approvals-Eintrag ausgeführt.
 * - Keine stillen Paid-Fallbacks: Modellwahl und Gateway erzwingen den Kostenmodus.
 * - Nicht verfügbare Tools führen zu einem ehrlichen Fehler statt zu Attrappen.
 */
export async function executeMission(input: {
  supabase: AppSupabaseClient;
  admin: SupabaseClient;
  userId: string;
  missionId: string;
}): Promise<ExecuteMissionResult> {
  const { supabase, admin, userId, missionId } = input;

  const { data: missionData, error: missionError } = await supabase
    .from("missions")
    .select("*")
    .eq("id", missionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (missionError) {
    console.error("EXECUTION MISSION LOAD ERROR", missionError.code ?? "unknown");
    return { ok: false, status: 500, error: "Mission konnte nicht geladen werden." };
  }
  const mission = (missionData as MissionRow | null) ?? null;
  if (!mission) {
    return { ok: false, status: 404, error: "Mission nicht gefunden." };
  }

  // Verbindliche Server-Obergrenze: eine Mission kann den Kostenmodus nie
  // weniger restriktiv machen als CTRLON_COST_MODE.
  const effectiveCostMode = resolveEffectiveCostMode(mission.cost_mode, process.env);

  if (mission.status === "awaiting_approval") {
    return {
      ok: false,
      status: 409,
      error: "Bitte entscheide zuerst über die offenen Freigaben.",
    };
  }
  if (mission.status !== "running") {
    return {
      ok: false,
      status: 409,
      error: "Die Mission muss den Status 'läuft' haben, um ausgeführt zu werden.",
    };
  }

  const { data: stepsData, error: stepsError } = await supabase
    .from("mission_steps")
    .select("*")
    .eq("mission_id", mission.id)
    .eq("user_id", userId)
    .eq("plan_version", mission.active_plan_version)
    .order("step_order", { ascending: true });

  if (stepsError) {
    console.error("EXECUTION STEPS LOAD ERROR", stepsError.code ?? "unknown");
    return { ok: false, status: 500, error: "Schritte konnten nicht geladen werden." };
  }

  const steps = (stepsData ?? []) as MissionStepRow[];
  if (steps.length === 0) {
    return {
      ok: false,
      status: 409,
      error: "Es ist kein Plan für diese Mission vorhanden.",
    };
  }
  if (steps.some((step) => step.status === "running")) {
    return {
      ok: false,
      status: 409,
      error: "Die Mission wird bereits ausgeführt.",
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

  // Run-Protokoll (best effort; Tabelle kommt aus der AI-Core-Migration).
  let runId: string | null = null;
  {
    const { data: runData, error: runError } = await supabase
      .from("mission_runs")
      .insert({
        user_id: userId,
        mission_id: mission.id,
        plan_version: mission.active_plan_version,
        status: "running",
      })
      .select("id")
      .single();

    if (runError) {
      if (!isMissingTableError(runError)) {
        console.error("RUN CREATE ERROR", runError.code ?? "unknown");
      }
    } else if (runData) {
      runId = (runData as { id: string }).id;
    }
  }

  const logger = createRunLogger(admin, {
    userId,
    missionId: mission.id,
    runId,
  });

  await writeAuditEvent(admin, {
    userId,
    missionId: mission.id,
    actor: "system",
    eventType: "mission.execution_started",
    payload: {
      run_id: runId,
      plan_version: mission.active_plan_version,
      step_count: steps.length,
    },
  });
  await logger({
    level: "info",
    eventType: "mission.execution_started",
    message: `Ausführung gestartet (${steps.length} Schritte, Planversion ${mission.active_plan_version}).`,
    data: { run_id: runId },
  });

  const schedule = buildExecutionWaves(steps as SchedulableStep[]);
  if (schedule.errors.length > 0) {
    await logger({
      level: "error",
      eventType: "mission.invalid_plan",
      message: "Der Plan enthält ungültige Abhängigkeiten.",
      data: { errors: schedule.errors },
    });
    return {
      ok: false,
      status: 422,
      error: "Der Plan enthält ungültige Abhängigkeiten.",
      extra: { dependencies: schedule.errors },
    };
  }

  const context: UserAIContext = await loadUserAIContext(supabase, userId);
  const knowledgeItems = await loadKnowledgeItems(supabase, userId);
  const memories = await loadMemories(supabase, userId);
  const tools = listTools({
    hasConnectedModel: context.hasConnectedModel,
    env: process.env,
  });

  // Bereits angefallene Missionskosten für das missionsweite Kostenlimit.
  let missionCostEur = 0;
  {
    const { data: usageRows, error: usageLoadError } = await supabase
      .from("usage_costs")
      .select("cost_eur")
      .eq("mission_id", mission.id)
      .eq("user_id", userId);
    if (usageLoadError) {
      if (!isMissingTableError(usageLoadError)) {
        console.error("USAGE LOAD ERROR", usageLoadError.code ?? "unknown");
      }
    } else if (Array.isArray(usageRows)) {
      missionCostEur = usageRows.reduce((sum, row) => {
        const value = Number((row as { cost_eur?: unknown }).cost_eur ?? 0);
        return sum + (Number.isFinite(value) ? value : 0);
      }, 0);
    }
  }

  const statusByOrder = new Map<number, string>();
  for (const step of steps) statusByOrder.set(step.step_order, step.status);

  const completedOutputs: Array<{
    stepOrder: number;
    title: string;
    output: string;
  }> = [];

  const executedIds: string[] = [];
  const failedIds: string[] = [];
  const skippedIds: string[] = [];
  const awaitingIds: string[] = [];

  const updateStepStatus = async (
    step: MissionStepRow,
    patch: Record<string, unknown>
  ): Promise<boolean> => {
    const { data, error } = await supabase
      .from("mission_steps")
      .update(patch)
      .eq("id", step.id)
      .eq("mission_id", mission.id)
      .eq("user_id", userId)
      .select("id");

    if (error) {
      console.error("STEP UPDATE ERROR", error.code ?? "unknown");
      return false;
    }
    return (data?.length ?? 0) > 0;
  };

  const claimStep = async (step: MissionStepRow): Promise<boolean> => {
    const { data, error } = await supabase
      .from("mission_steps")
      .update({ status: "running" })
      .eq("id", step.id)
      .eq("mission_id", mission.id)
      .eq("user_id", userId)
      .in("status", ["pending", "awaiting_approval"])
      .select("id");

    if (error) {
      console.error("STEP CLAIM ERROR", error.code ?? "unknown");
      throw new Error("step_claim_failed");
    }
    return (data?.length ?? 0) > 0;
  };

  const failStep = async (
    step: MissionStepRow,
    errorPayload: StepErrorPayload,
    meta: { modelSlug?: string | null; agentKey?: string | null } = {}
  ): Promise<StepOutcome> => {
    await updateStepStatus(step, {
      status: "failed",
      error_json: errorPayload,
      output_json: null,
      attempt_count: Math.min(step.attempt_count + 1, MAX_ATTEMPTS),
      ...(meta.modelSlug !== undefined ? { model_slug: meta.modelSlug } : {}),
    });
    statusByOrder.set(step.step_order, "failed");
    failedIds.push(step.id);
    await logger({
      level: "error",
      eventType: "step.failed",
      message: `Schritt ${step.step_order} fehlgeschlagen: ${errorPayload.message}`,
      data: errorPayload,
      stepId: step.id,
      agentKey: meta.agentKey ?? null,
    });
    await writeAuditEvent(admin, {
      userId,
      missionId: mission.id,
      stepId: step.id,
      actor: "system",
      eventType: "step.failed",
      payload: { code: errorPayload.code, message: errorPayload.message },
    });
    return "failed";
  };

  const skipStep = async (
    step: MissionStepRow,
    reason: StepErrorPayload
  ): Promise<StepOutcome> => {
    await updateStepStatus(step, {
      status: "skipped",
      error_json: reason,
    });
    statusByOrder.set(step.step_order, "skipped");
    skippedIds.push(step.id);
    await logger({
      level: "warn",
      eventType: "step.skipped",
      message: `Schritt ${step.step_order} übersprungen: ${reason.message}`,
      data: reason,
      stepId: step.id,
    });
    return "skipped";
  };

  // Vom Scheduler als blockiert markierte Schritte direkt überspringen.
  const blockedByOrder = new Map<number, string>();
  for (const item of schedule.blocked) {
    blockedByOrder.set(item.stepOrder, item.message);
  }
  for (const step of steps) {
    const blockedMessage = blockedByOrder.get(step.step_order);
    if (blockedMessage && ["pending", "awaiting_approval", "running"].includes(step.status)) {
      await skipStep(step, { code: "dependency_failed", message: blockedMessage });
    }
  }

  const requestApproval = async (options: {
    step: MissionStepRow;
    actionType: ActionType;
    reason: string;
    riskLevel: RiskLevel;
    estimatedCostEur: number;
    existingPending: ApprovalRow | null;
    agentKey?: string | null;
  }): Promise<StepOutcome> => {
    const { step, actionType, reason, riskLevel, estimatedCostEur } = options;
    let approvalId = options.existingPending?.id ?? null;

    if (!approvalId) {
      const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS).toISOString();
      const { data: inserted, error } = await admin
        .from("approvals")
        .insert({
          user_id: userId,
          mission_id: mission.id,
          step_id: step.id,
          action_type: actionType,
          risk_level: riskLevel,
          reason: reason.slice(0, 1000),
          estimated_cost_eur: estimatedCostEur,
          status: "pending",
          expires_at: expiresAt,
        })
        .select("id")
        .single();

      if (error || !inserted) {
        console.error("APPROVAL CREATE ERROR", error?.code ?? "unknown");
        return failStep(
          step,
          {
            code: "approval_create_failed",
            message: "Freigabe konnte nicht erstellt werden.",
          },
          { agentKey: options.agentKey ?? null }
        );
      }

      approvalId = (inserted as { id: string }).id;
      await writeAuditEvent(admin, {
        userId,
        missionId: mission.id,
        stepId: step.id,
        actor: "system",
        eventType: "approval.requested",
        payload: {
          approval_id: approvalId,
          action_type: actionType,
          risk_level: riskLevel,
          estimated_cost_eur: estimatedCostEur,
          expires_at: expiresAt,
          source: "execution",
        },
      });
      await createNotification(admin, {
        userId,
        missionId: mission.id,
        approvalId,
        kind: "approval_required",
        title: "Freigabe erforderlich",
        body: `Mission "${mission.goal.slice(0, 120)}" wartet auf deine Freigabe für Schritt "${step.title}".`,
      });
    }

    const stepUpdated = await updateStepStatus(step, {
      status: "awaiting_approval",
      risk_level: riskLevel,
    });
    if (!stepUpdated) {
      await logger({
        level: "error",
        eventType: "step.approval_error",
        message: `Schritt ${step.step_order} konnte nicht auf 'Freigabe ausstehend' gesetzt werden.`,
        stepId: step.id,
      });
      return failStep(
        step,
        {
          code: "approval_state_failed",
          message: "Schritt konnte nicht auf Freigabe umgestellt werden.",
        },
        { agentKey: options.agentKey ?? null }
      );
    }

    statusByOrder.set(step.step_order, "awaiting_approval");
    awaitingIds.push(step.id);

    const missionUpdated = await updateMissionStatus(
      supabase,
      mission.id,
      userId,
      ["running"],
      "awaiting_approval"
    );
    if (!missionUpdated) {
      const { data: current } = await supabase
        .from("missions")
        .select("status")
        .eq("id", mission.id)
        .eq("user_id", userId)
        .maybeSingle();
      if ((current as { status?: string } | null)?.status !== "awaiting_approval") {
        await logger({
          level: "warn",
          eventType: "mission.approval_status_warn",
          message:
            "Mission konnte nicht auf 'Freigabe ausstehend' gesetzt werden.",
          stepId: step.id,
        });
      }
    }

    await logger({
      level: "info",
      eventType: "step.awaiting_approval",
      message: `Schritt ${step.step_order} wartet auf Freigabe: ${reason}`,
      data: { approval_id: approvalId, estimated_cost_eur: estimatedCostEur },
      stepId: step.id,
      agentKey: options.agentKey ?? null,
    });

    return "awaiting_approval";
  };

  const processStep = async (step: MissionStepRow): Promise<StepOutcome> => {
    const actionType = step.action_type as ActionType;
    const inputJson = isPlainObject(step.input_json) ? step.input_json : {};
    const stepMeta = readStepCostAndPermission(step.input_json);
    const instructions =
      typeof inputJson.instructions === "string" ? inputJson.instructions : "";

    if (step.attempt_count >= MAX_ATTEMPTS) {
      return failStep(step, {
        code: "max_attempts",
        message: "Maximale Versuchszahl für diesen Schritt erreicht.",
      });
    }

    // Abhängigkeiten gegen den aktuellen Ausführungsstand prüfen.
    const dependsOn = Array.isArray(inputJson.depends_on)
      ? inputJson.depends_on.filter(
          (item): item is number =>
            typeof item === "number" && Number.isInteger(item) && item >= 1
        )
      : [];
    for (const dep of dependsOn) {
      if (statusByOrder.get(dep) !== "completed") {
        return skipStep(step, {
          code: "dependency_failed",
          message: `Schritt ${step.step_order} übersprungen, weil Schritt ${dep} nicht erfolgreich abgeschlossen wurde.`,
        });
      }
    }

    // Freigaben für diesen Schritt laden und abgelaufene markieren.
    const { data: approvalRows, error: approvalsError } = await supabase
      .from("approvals")
      .select("*")
      .eq("mission_id", mission.id)
      .eq("step_id", step.id)
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (approvalsError) {
      console.error("APPROVALS LOAD ERROR", approvalsError.code ?? "unknown");
      return failStep(step, {
        code: "approvals_unavailable",
        message: "Freigaben konnten nicht geprüft werden.",
      });
    }

    const approvals = (approvalRows ?? []) as ApprovalRow[];
    const approvedApproval = approvals.find((a) => a.status === "approved") ?? null;
    let pendingApproval = approvals.find((a) => a.status === "pending") ?? null;

    if (
      pendingApproval &&
      new Date(pendingApproval.expires_at).getTime() <= Date.now()
    ) {
      const now = new Date().toISOString();
      await admin
        .from("approvals")
        .update({ status: "expired", decided_at: now })
        .eq("id", pendingApproval.id)
        .eq("user_id", userId)
        .eq("status", "pending");
      await writeAuditEvent(admin, {
        userId,
        missionId: mission.id,
        stepId: step.id,
        actor: "system",
        eventType: "approval.expired",
        payload: {
          approval_id: pendingApproval.id,
          action_type: actionType,
        },
      });
      pendingApproval = null;
    }

    // Offene Freigabe blockiert den Schritt (auch bei manuell angefragten).
    if (pendingApproval) {
      await updateStepStatus(step, { status: "awaiting_approval" });
      statusByOrder.set(step.step_order, "awaiting_approval");
      awaitingIds.push(step.id);
      await updateMissionStatus(
        supabase,
        mission.id,
        userId,
        ["running"],
        "awaiting_approval"
      );
      await logger({
        level: "info",
        eventType: "step.awaiting_approval",
        message: `Schritt ${step.step_order} wartet auf eine offene Freigabe.`,
        data: { approval_id: pendingApproval.id },
        stepId: step.id,
      });
      return "awaiting_approval";
    }

    const hasExplicitApproval = approvedApproval !== null;

    // ---------------------------------------------------------------------
    // Modellgestützte Schritte
    // ---------------------------------------------------------------------
    if (MODEL_ACTIONS.has(actionType)) {
      const query = `${mission.goal} ${step.title} ${instructions}`.slice(0, 2000);
      const knowledgeResults = searchKnowledge(knowledgeItems, query, {
        limit: 5,
      });
      const knowledgeContext = buildKnowledgeContext(knowledgeResults);
      const relevantMemories = selectRelevantMemories(memories, {
        query,
        taskType: mission.task_type,
        limit: 3,
      });
      const memoryContext = buildMemoryContext(relevantMemories);

      const preferredAgentKey =
        typeof inputJson.agent_key === "string" ? inputJson.agent_key : null;
      const agent =
        getAgentByKey(context.agents, preferredAgentKey) ??
        selectAgentForStep({
          actionType,
          taskType: mission.task_type,
          agents: context.agents,
          preferredAgentKey,
        });

      if (!agent) {
        return failStep(step, {
          code: "no_agent",
          message: "Kein aktiver Agent für diesen Schritt verfügbar.",
        });
      }

      const task = buildTaskSpec({
        missionId: mission.id,
        stepId: step.id,
        goal: mission.goal,
        taskType: mission.task_type,
        actionType,
        stepTitle: step.title,
        costMode: effectiveCostMode,
        stepInput: { ...inputJson, instructions },
        previousOutputs: [...completedOutputs].sort(
          (a, b) => a.stepOrder - b.stepOrder
        ),
        knowledgeContext: [memoryContext, knowledgeContext]
          .filter((part) => part.length > 0)
          .join("\n\n"),
        agentKey: agent.key,
        preferredModelSlug: step.model_slug ?? agent.preferredModelSlug,
      });

      let selectedModel = resolveModelBySlug(context.catalog, step.model_slug);
      let routeReason = "";

      if (!selectedModel) {
        const route = routeModel({
          task: {
            ...task,
            preferredModelSlug: step.model_slug ?? agent.preferredModelSlug,
          },
          costMode: effectiveCostMode,
          requireEuOrZeroRetention: context.requireEuOrZeroRetention,
          policies,
          catalog: context.catalog,
          evidence: context.evidence,
          hasExplicitApproval,
        });

        if (route.blocked || !route.selected) {
          return failStep(
            step,
            {
              code: "no_model",
              message:
                route.reason ||
                "Kein passendes Modell im aktuellen Kostenmodus verfügbar.",
            },
            { agentKey: agent.key }
          );
        }
        selectedModel = route.selected;
        routeReason = route.reason;
      }

      const userPrompt = buildUserPrompt(task);
      const estimatedCostEur = estimateMaxCostEur(
        selectedModel,
        agent.systemPrompt.length + userPrompt.length,
        task.maxOutputTokens
      );

      const evaluationInput = {
        actionType,
        autonomyLevel,
        costMode: effectiveCostMode,
        estimatedCostEur,
        hasExplicitApproval,
        hasDocumentPermission: stepMeta.hasDocumentPermission,
        usesExternalModel: true,
        policies,
      };
      const decision = applyMissionSafetyGuards(
        evaluationInput,
        evaluateActionPolicy(evaluationInput)
      );

      if (!decision.allowed && decision.blockedByPolicy) {
        return failStep(
          step,
          {
            code: "blocked_by_policy",
            message: decision.reason,
            model_slug: selectedModel.slug,
          },
          { modelSlug: selectedModel.slug, agentKey: agent.key }
        );
      }

      const budget = evaluateMissionBudget({
        policies,
        currentCostEur: missionCostEur,
        nextEstimatedEur: estimatedCostEur,
      });
      if (!budget.allowed) {
        return failStep(
          step,
          {
            code: "mission_budget_exceeded",
            message:
              budget.reason ?? "Das missionsweite Kostenlimit wurde überschritten.",
            model_slug: selectedModel.slug,
          },
          { modelSlug: selectedModel.slug, agentKey: agent.key }
        );
      }

      if (!decision.allowed) {
        if (!decision.requiresApproval) {
          return failStep(
            step,
            {
              code: "action_not_allowed",
              message: decision.reason,
              model_slug: selectedModel.slug,
            },
            { modelSlug: selectedModel.slug, agentKey: agent.key }
          );
        }
        return requestApproval({
          step,
          actionType,
          reason: routeReason
            ? `${decision.reason} (${routeReason})`
            : decision.reason,
          riskLevel: decision.riskLevel,
          estimatedCostEur,
          existingPending: pendingApproval,
          agentKey: agent.key,
        });
      }

      const provider = getProviderForModel(context.providers, selectedModel);
      if (!provider) {
        return failStep(
          step,
          {
            code: "provider_missing",
            message: `Provider "${selectedModel.provider}" ist nicht konfiguriert.`,
          },
          { modelSlug: selectedModel.slug, agentKey: agent.key }
        );
      }

      const providerApiKey = provider.isCustom
        ? await getProviderSecret(admin, userId, provider.key)
        : undefined;
      if (provider.isCustom && !providerApiKey) {
        return failStep(
          step,
          {
            code: "provider_not_connected",
            message: "Der gespeicherte Provider-Schlüssel ist nicht verfügbar.",
          },
          { modelSlug: selectedModel.slug, agentKey: agent.key }
        );
      }

      const MAX_MODEL_ATTEMPTS = 2;
      let callResult: Awaited<ReturnType<typeof callModel>> | null = null;
      for (let modelAttempt = 1; modelAttempt <= MAX_MODEL_ATTEMPTS; modelAttempt++) {
        callResult = await callModel({
          provider,
          model: selectedModel,
          apiKey: providerApiKey ?? undefined,
          system: agent.systemPrompt,
          userPrompt,
          maxOutputTokens: task.maxOutputTokens,
          costMode: effectiveCostMode,
          hasExplicitApproval,
          timeoutMs: 45000,
        });
        missionCostEur += Math.max(callResult.costEur ?? 0, 0);

        if (callResult.usage || callResult.costEur !== undefined) {
          const { error: usageError } = await admin.from("usage_costs").insert({
            user_id: userId,
            mission_id: mission.id,
            step_id: step.id,
            run_id: runId,
            provider: selectedModel.provider,
            model_slug: selectedModel.slug,
            input_tokens: callResult.usage?.inputTokens ?? 0,
            output_tokens: callResult.usage?.outputTokens ?? 0,
            cost_eur: callResult.costEur ?? 0,
            latency_ms: callResult.latencyMs,
            status: callResult.ok ? "success" : "error",
            error_code: callResult.errorCode ?? null,
          });
          if (usageError && !isMissingTableError(usageError)) {
            console.error("USAGE WRITE ERROR", usageError.code ?? "unknown");
          }
        }

        if (callResult.ok && callResult.text) break;

        const retryable = RETRYABLE_MODEL_ERRORS.has(callResult.errorCode ?? "");
        if (!retryable || modelAttempt >= MAX_MODEL_ATTEMPTS) break;

        await logger({
          level: "warn",
          eventType: "step.retry",
          message: `Schritt ${step.step_order}: Modellaufruf fehlgeschlagen (${callResult.errorCode}), Versuch ${modelAttempt + 1} folgt.`,
          data: {
            attempt: modelAttempt,
            max_attempts: MAX_MODEL_ATTEMPTS,
            error_code: callResult.errorCode,
          },
          stepId: step.id,
          agentKey: agent.key,
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
      }

      if (!callResult || !callResult.ok || !callResult.text) {
        return failStep(
          step,
          {
            code: callResult?.errorCode ?? "provider_error",
            message:
              callResult?.error ?? "Der Modellaufruf ist fehlgeschlagen.",
            model_slug: selectedModel.slug,
            latency_ms: callResult?.latencyMs ?? 0,
          },
          { modelSlug: selectedModel.slug, agentKey: agent.key }
        );
      }

      const output = {
        text: callResult.text,
        model_slug: selectedModel.slug,
        provider: selectedModel.provider,
        agent_key: agent.key,
        usage: callResult.usage ?? null,
        cost_eur: callResult.costEur ?? 0,
        latency_ms: callResult.latencyMs,
        knowledge_sources: knowledgeResults.map((result) => ({
          id: result.id,
          title: result.title,
        })),
        memory_ids: relevantMemories.map((item) => item.memory.id),
      };

      const updated = await updateStepStatus(step, {
        status: "completed",
        output_json: output,
        error_json: null,
        attempt_count: Math.min(step.attempt_count + 1, MAX_ATTEMPTS),
        model_slug: selectedModel.slug,
      });

      if (!updated) {
        return failStep(
          step,
          {
            code: "step_save_failed",
            message: "Schrittergebnis konnte nicht gespeichert werden.",
          },
          { modelSlug: selectedModel.slug, agentKey: agent.key }
        );
      }

      statusByOrder.set(step.step_order, "completed");
      executedIds.push(step.id);
      completedOutputs.push({
        stepOrder: step.step_order,
        title: step.title,
        output: callResult.text,
      });
      await logger({
        level: "info",
        eventType: "step.completed",
        message: `Schritt ${step.step_order} mit ${selectedModel.displayName} abgeschlossen.`,
        data: {
          model_slug: selectedModel.slug,
          agent_key: agent.key,
          cost_eur: callResult.costEur ?? 0,
          latency_ms: callResult.latencyMs,
        },
        stepId: step.id,
        agentKey: agent.key,
      });
      await writeAuditEvent(admin, {
        userId,
        missionId: mission.id,
        stepId: step.id,
        actor: "system",
        eventType: "step.completed",
        payload: {
          model_slug: selectedModel.slug,
          agent_key: agent.key,
          cost_eur: callResult.costEur ?? 0,
          latency_ms: callResult.latencyMs,
          explicit_approval: hasExplicitApproval,
        },
      });
      return "completed";
    }

    // ---------------------------------------------------------------------
    // Tool-/Aktionsschritte
    // ---------------------------------------------------------------------
    const tool = selectToolForAction(actionType, tools);
    if (!tool || !tool.available) {
      return failStep(
        step,
        {
          code: "tool_unavailable",
          message:
            tool?.unavailableReason ??
            `Für "${actionType}" ist kein ausführbares Tool verfügbar.`,
        },
        { agentKey: typeof inputJson.agent_key === "string" ? inputJson.agent_key : null }
      );
    }

    const evaluationInput = {
      actionType,
      autonomyLevel,
      costMode: effectiveCostMode,
      estimatedCostEur: stepMeta.estimatedCostEur,
      hasExplicitApproval,
      hasDocumentPermission: stepMeta.hasDocumentPermission,
      usesExternalModel: false,
      policies,
    };
    const decision = applyMissionSafetyGuards(
      evaluationInput,
      evaluateActionPolicy(evaluationInput)
    );

    if (!decision.allowed && decision.blockedByPolicy) {
      return failStep(step, {
        code: "blocked_by_policy",
        message: decision.reason,
      });
    }
    if (!decision.allowed) {
      if (!decision.requiresApproval) {
        return failStep(step, {
          code: "action_not_allowed",
          message: decision.reason,
        });
      }
      return requestApproval({
        step,
        actionType,
        reason: decision.reason,
        riskLevel: decision.riskLevel,
        estimatedCostEur: stepMeta.estimatedCostEur,
        existingPending: pendingApproval,
      });
    }

    let output: Record<string, unknown> | null = null;
    let errorPayload: StepErrorPayload | null = null;

    if (actionType === "modify_data") {
      const { data: freshMission, error: freshError } = await supabase
        .from("missions")
        .select("context_json")
        .eq("id", mission.id)
        .eq("user_id", userId)
        .maybeSingle();

      if (freshError || !freshMission) {
        errorPayload = {
          code: "context_load_failed",
          message: "Missionskontext konnte nicht geladen werden.",
        };
      } else {
        const currentContext = isPlainObject(
          (freshMission as { context_json?: unknown }).context_json
        )
          ? ((freshMission as { context_json: Record<string, unknown> })
              .context_json)
          : {};
        const patch = isPlainObject(inputJson.context_patch)
          ? inputJson.context_patch
          : {};
        const existingChanges = Array.isArray(currentContext.applied_changes)
          ? (currentContext.applied_changes as unknown[])
          : [];
        const appliedAt = new Date().toISOString();
        const nextContext = {
          ...currentContext,
          ...patch,
          applied_changes: [
            ...existingChanges,
            {
              step_id: step.id,
              step_order: step.step_order,
              title: step.title,
              at: appliedAt,
              patch,
            },
          ],
        };

        const { error: contextError } = await supabase
          .from("missions")
          .update({ context_json: nextContext })
          .eq("id", mission.id)
          .eq("user_id", userId);

        if (contextError) {
          console.error("CONTEXT UPDATE ERROR", contextError.code ?? "unknown");
          errorPayload = {
            code: "context_update_failed",
            message: "Missionskontext konnte nicht aktualisiert werden.",
          };
        } else {
          output = {
            text: "Missionskontext wurde aktualisiert.",
            patch,
            applied_at: appliedAt,
          };
        }
      }
    } else if (actionType === "send_email") {
      const to = typeof inputJson.to === "string" ? inputJson.to : "";
      const subject =
        typeof inputJson.subject === "string" ? inputJson.subject : "";
      const body = typeof inputJson.body === "string" ? inputJson.body : "";
      if (!to || !subject || !body) {
        errorPayload = {
          code: "email_input_missing",
          message:
            "E-Mail-Schritt benötigt 'to', 'subject' und 'body' im Schritt-Input.",
        };
      } else {
        const result = await sendEmail({ to, subject, body });
        if (!result.ok) {
          errorPayload = { code: "email_send_failed", message: result.error };
        } else {
          output = {
            text: `E-Mail an ${to} wurde versendet.`,
            provider: "resend",
            message_id: result.messageId,
          };
        }
      }
    } else {
      errorPayload = {
        code: "action_not_implemented",
        message: `Aktion "${actionType}" ist in dieser Version nicht ausführbar.`,
      };
    }

    if (errorPayload || !output) {
      return failStep(
        step,
        errorPayload ?? {
          code: "step_failed",
          message: "Schritt konnte nicht ausgeführt werden.",
        }
      );
    }

    const updated = await updateStepStatus(step, {
      status: "completed",
      output_json: output,
      error_json: null,
      attempt_count: Math.min(step.attempt_count + 1, MAX_ATTEMPTS),
    });
    if (!updated) {
      return failStep(step, {
        code: "step_save_failed",
        message: "Schrittergebnis konnte nicht gespeichert werden.",
      });
    }

    statusByOrder.set(step.step_order, "completed");
    executedIds.push(step.id);
    completedOutputs.push({
      stepOrder: step.step_order,
      title: step.title,
      output:
        typeof output.text === "string"
          ? output.text
          : `Schritt ${step.step_order} abgeschlossen.`,
    });
    await logger({
      level: "info",
      eventType: "step.completed",
      message: `Schritt ${step.step_order} (${actionType}) abgeschlossen.`,
      data: output,
      stepId: step.id,
    });
    await writeAuditEvent(admin, {
      userId,
      missionId: mission.id,
      stepId: step.id,
      actor: "system",
      eventType: "step.completed",
      payload: { action_type: actionType, explicit_approval: hasExplicitApproval },
    });
    return "completed";
  };

  // -----------------------------------------------------------------------
  // Wellenweise Ausführung (Abhängigkeiten respektierend)
  // -----------------------------------------------------------------------
  let externalStatus: MissionStatus | null = null;
  let concurrentConflict = false;
  let unexpectedError = false;

  const loadMissionStatus = async (): Promise<MissionStatus | null> => {
    const { data: statusRow } = await supabase
      .from("missions")
      .select("status")
      .eq("id", mission.id)
      .eq("user_id", userId)
      .maybeSingle();
    return (statusRow as { status?: MissionStatus } | null)?.status ?? null;
  };

  try {
    outer: for (const wave of schedule.waves) {
      const eligible = wave
        .map((waveStep) => steps.find((item) => item.id === waveStep.id))
        .filter(
          (step): step is MissionStepRow =>
            Boolean(step) && ["pending", "awaiting_approval"].includes(step!.status)
        );
      if (eligible.length === 0) continue;

      // Unabhängige, rein modellgestützte Schritte einer Welle parallel
      // ausführen. Schreibende/kritische Schritte bleiben sequenziell.
      const canRunParallel =
        eligible.length > 1 &&
        eligible.every((step) =>
          PARALLEL_SAFE_ACTIONS.has(step.action_type as ActionType)
        );

      if (canRunParallel) {
        const currentStatus = await loadMissionStatus();
        if (currentStatus && currentStatus !== "running") {
          externalStatus = currentStatus;
          break outer;
        }
        // Atomarer Anspruch je Schritt verhindert Doppelausführung.
        const claims = await Promise.all(eligible.map((step) => claimStep(step)));
        if (claims.some((claimed) => !claimed)) {
          concurrentConflict = true;
          break outer;
        }
        const outcomes = await Promise.all(eligible.map((step) => processStep(step)));
        if (outcomes.some((outcome) => outcome === "awaiting_approval")) {
          break outer;
        }
        continue;
      }

      for (const step of eligible) {
        const currentStatus = await loadMissionStatus();
        if (currentStatus && currentStatus !== "running") {
          externalStatus = currentStatus;
          break outer;
        }

        // Atomarer Anspruch verhindert parallele Doppelausführung desselben Schritts.
        const claimed = await claimStep(step);
        if (!claimed) {
          concurrentConflict = true;
          break outer;
        }

        const outcome = await processStep(step);
        if (outcome === "awaiting_approval") {
          // Weitere Schritte erst nach Freigabe-Entscheidung ausführen.
          break outer;
        }
      }
    }
  } catch (error) {
    unexpectedError = true;
    console.error(
      "EXECUTION LOOP ERROR",
      error instanceof Error ? error.message : "unknown"
    );
  }

  const completedCount = Array.from(statusByOrder.values()).filter(
    (status) => status === "completed"
  ).length;
  const failedCount = Array.from(statusByOrder.values()).filter(
    (status) => status === "failed"
  ).length;
  const skippedCount = Array.from(statusByOrder.values()).filter(
    (status) => status === "skipped" || status === "cancelled"
  ).length;

  const finishRun = async (
    status: "completed" | "failed" | "awaiting_approval" | "cancelled",
    summary: Record<string, unknown>
  ): Promise<void> => {
    if (!runId) return;
    const { error } = await admin
      .from("mission_runs")
      .update({
        status,
        summary_json: summary,
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId)
      .eq("user_id", userId);
    if (error && !isMissingTableError(error)) {
      console.error("RUN FINISH ERROR", error.code ?? "unknown");
    }
  };

  if (concurrentConflict) {
    await finishRun("cancelled", {
      reason: "concurrent_execution",
      completed_steps: completedCount,
      failed_steps: failedCount,
      skipped_steps: skippedCount,
    });
    await logger({
      level: "warn",
      eventType: "mission.concurrent_execution",
      message: "Parallele Ausführung erkannt und abgebrochen.",
    });
    return {
      ok: false,
      status: 409,
      error: "Die Mission wird bereits ausgeführt.",
    };
  }

  if (unexpectedError) {
    await finishRun("failed", {
      reason: "unexpected_error",
      completed_steps: completedCount,
      failed_steps: failedCount,
      skipped_steps: skippedCount,
    });
    await updateMissionStatus(supabase, mission.id, userId, ["running"], "failed");
    await writeAuditEvent(admin, {
      userId,
      missionId: mission.id,
      actor: "system",
      eventType: "mission.failed",
      payload: {
        run_id: runId,
        reason: "unexpected_error",
        completed_steps: completedCount,
        failed_steps: failedCount,
      },
    });
    await logger({
      level: "error",
      eventType: "mission.failed",
      message: "Die Ausführung wurde unerwartet beendet.",
    });
    await createNotification(admin, {
      userId,
      missionId: mission.id,
      kind: "mission_failed",
      title: "Mission fehlgeschlagen",
      body: `Die Mission "${mission.goal.slice(0, 120)}" wurde unerwartet beendet.`,
    });
    return {
      ok: false,
      status: 500,
      error:
        "Die Ausführung wurde unerwartet beendet. Prüfe die Schrittdetails und versuche es erneut.",
      extra: { runId },
    };
  }

  if (awaitingIds.length > 0) {
    await finishRun("awaiting_approval", {
      completed_steps: completedCount,
      failed_steps: failedCount,
      skipped_steps: skippedCount,
      awaiting_approval_steps: awaitingIds.length,
    });
    await writeAuditEvent(admin, {
      userId,
      missionId: mission.id,
      actor: "system",
      eventType: "mission.awaiting_approval",
      payload: {
        run_id: runId,
        awaiting_step_ids: awaitingIds,
        completed_steps: completedCount,
      },
    });
    return {
      ok: true,
      missionStatus: "awaiting_approval",
      executedSteps: executedIds.length,
      completedSteps: completedCount,
      failedStepIds: failedIds,
      skippedStepIds: skippedIds,
      awaitingApprovalStepIds: awaitingIds,
      runId,
      message:
        "Die Ausführung wartet auf deine Freigabe. Bitte entscheide über die offenen Freigaben und setze die Mission danach fort.",
    };
  }

  if (externalStatus) {
    if (runId) {
      await admin
        .from("mission_runs")
        .update({
          status: externalStatus === "cancelled" ? "cancelled" : "failed",
          summary_json: {
            completed_steps: completedCount,
            failed_steps: failedCount,
            skipped_steps: skippedCount,
            external_status: externalStatus,
          },
          finished_at: new Date().toISOString(),
        })
        .eq("id", runId)
        .eq("user_id", userId);
    }
    return {
      ok: true,
      missionStatus: externalStatus,
      executedSteps: executedIds.length,
      completedSteps: completedCount,
      failedStepIds: failedIds,
      skippedStepIds: skippedIds,
      awaitingApprovalStepIds: [],
      runId,
      message: "Die Ausführung wurde durch eine Statusänderung beendet.",
    };
  }

  const totalSteps = steps.length;
  let finalStatus: MissionStatus = "failed";
  if (failedCount === 0 && skippedCount === 0 && completedCount === totalSteps) {
    finalStatus = "completed";
  }

  const missionUpdated = await updateMissionStatus(
    supabase,
    mission.id,
    userId,
    ["running"],
    finalStatus
  );
  if (!missionUpdated) {
    const { data: current } = await supabase
      .from("missions")
      .select("status")
      .eq("id", mission.id)
      .eq("user_id", userId)
      .maybeSingle();
    const currentStatus = (current as { status?: MissionStatus } | null)?.status;
    if (currentStatus) finalStatus = currentStatus;
  }

  let evaluation: ExecuteMissionSuccess["evaluation"] | undefined;

  if (finalStatus === "completed") {
    await finishRun("completed", {
      completed_steps: completedCount,
      total_steps: totalSteps,
    });
    await writeAuditEvent(admin, {
      userId,
      missionId: mission.id,
      actor: "system",
      eventType: "mission.completed",
      payload: {
        run_id: runId,
        completed_steps: completedCount,
        total_steps: totalSteps,
      },
    });

    const evaluationResult = await evaluateAndRecordOutcome({
      supabase,
      admin,
      userId,
      missionId: mission.id,
    });

    if (evaluationResult.ok) {
      evaluation = {
        quality_score: evaluationResult.outcome.quality_score,
        passed_checks: evaluationResult.outcome.passed_checks,
        memoryId: evaluationResult.memory?.id ?? null,
        memoryAction: evaluationResult.memory?.action ?? null,
        learningOutcomeId: evaluationResult.learning?.outcome_id ?? null,
        learningRevision: evaluationResult.learning?.revision ?? null,
        learningStrategyKey: evaluationResult.learning?.strategy_key ?? null,
      };
    } else {
      await logger({
        level: "warn",
        eventType: "mission.evaluation_failed",
        message: `Auswertung fehlgeschlagen: ${evaluationResult.error}`,
      });
    }

    await logger({
      level: "info",
      eventType: "mission.completed",
      message: "Mission erfolgreich abgeschlossen.",
      data: {
        completed_steps: completedCount,
        total_steps: totalSteps,
        evaluation,
      },
    });
    await createNotification(admin, {
      userId,
      missionId: mission.id,
      kind: "mission_completed",
      title: "Mission abgeschlossen",
      body: `Die Mission "${mission.goal.slice(0, 120)}" wurde erfolgreich abgeschlossen.`,
    });

    return {
      ok: true,
      missionStatus: "completed",
      executedSteps: executedIds.length,
      completedSteps: completedCount,
      failedStepIds: failedIds,
      skippedStepIds: skippedIds,
      awaitingApprovalStepIds: [],
      runId,
      message: "Mission erfolgreich abgeschlossen.",
      evaluation,
    };
  }

  if (finalStatus === "failed") {
    await finishRun("failed", {
      completed_steps: completedCount,
      failed_steps: failedCount,
      skipped_steps: skippedCount,
      total_steps: totalSteps,
    });
    await writeAuditEvent(admin, {
      userId,
      missionId: mission.id,
      actor: "system",
      eventType: "mission.failed",
      payload: {
        run_id: runId,
        completed_steps: completedCount,
        failed_steps: failedCount,
        skipped_steps: skippedCount,
        total_steps: totalSteps,
      },
    });
    await logger({
      level: "error",
      eventType: "mission.failed",
      message: "Mission mit Fehlern beendet.",
      data: {
        completed_steps: completedCount,
        failed_steps: failedCount,
        skipped_steps: skippedCount,
      },
    });
    // Auch fehlgeschlagene Missionen werden ehrlich bewertet und im Outcome
    // Ledger erfasst (negative Evidenz ist Lernsignal, keine Erfolgsmeldung).
    const failedEvaluationResult = await evaluateAndRecordOutcome({
      supabase,
      admin,
      userId,
      missionId: mission.id,
    });
    if (!failedEvaluationResult.ok) {
      await logger({
        level: "warn",
        eventType: "mission.evaluation_failed",
        message: `Auswertung fehlgeschlagen: ${failedEvaluationResult.error}`,
      });
    } else {
      evaluation = {
        quality_score: failedEvaluationResult.outcome.quality_score,
        passed_checks: failedEvaluationResult.outcome.passed_checks,
        memoryId: failedEvaluationResult.memory?.id ?? null,
        memoryAction: failedEvaluationResult.memory?.action ?? null,
        learningOutcomeId: failedEvaluationResult.learning?.outcome_id ?? null,
        learningRevision: failedEvaluationResult.learning?.revision ?? null,
        learningStrategyKey: failedEvaluationResult.learning?.strategy_key ?? null,
      };
    }
    await createNotification(admin, {
      userId,
      missionId: mission.id,
      kind: "mission_failed",
      title: "Mission fehlgeschlagen",
      body: `Die Mission "${mission.goal.slice(0, 120)}" wurde mit Fehlern beendet.`,
    });
  }

  return {
    ok: true,
    missionStatus: finalStatus,
    executedSteps: executedIds.length,
    completedSteps: completedCount,
    failedStepIds: failedIds,
    skippedStepIds: skippedIds,
    awaitingApprovalStepIds: [],
    runId,
    evaluation,
    message:
      finalStatus === "failed"
        ? "Die Mission wurde mit Fehlern beendet. Prüfe die Schrittdetails."
        : "Ausführung abgeschlossen.",
  };
}
