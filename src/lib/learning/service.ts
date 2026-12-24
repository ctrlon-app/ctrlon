import type { SupabaseClient } from "@supabase/supabase-js";
import { getCostMode } from "@/lib/ai/pricing";
import type { ModelEvidence, ModelInfo } from "@/lib/ai/types";
import { writeAuditEvent } from "@/lib/server/core";
import { isMissingTableError } from "@/lib/server/route-utils";
import type {
  ApprovalRow,
  AuditEventRow,
  MissionEvaluationRow,
  MissionRow,
  MissionStepRow,
} from "@/lib/missions/rows";
import type { CostMode, PolicyRule } from "@/lib/missions/types";
import type { OutcomeUsageLike } from "@/lib/optimizer/outcome";
import {
  evaluateLearningDimensions,
  type LearningEvaluationResult,
} from "./evaluation";
import {
  buildStrategyDescriptor,
  deriveComparisonGroup,
  type LearningComplexity,
} from "./strategy";
import {
  buildBenchmarkCases,
  runBenchmarkExperiment,
  type BenchmarkExperimentResult,
} from "./experiments";
import {
  computeStrategyComparison,
  dedupeLatestOutcomes,
  emptyStrategyStats,
  findStrategyStats,
  summarizeStrategies,
  wilsonInterval,
} from "./stats";
import {
  detectRegression,
  evaluateMeasuredAdoption,
  evaluateSimulatedAdoption,
  sanitizeCandidateDefinition,
  validateCandidateSafetyInvariants,
  type RegressionCheck,
} from "./policy-controller";
import {
  comparisonSubjectKey,
  computeInsightValidity,
  findContradictingInsights,
  nextInsightVersion,
  trendForVerdict,
  trustLevelForEvidence,
} from "./insights";
import { hashObject, hashText } from "./hash";
import { goalExcerpt, redactRecord, redactText, redactValue } from "./redact";
import {
  LEARNING_INSUFFICIENT_MESSAGE,
  LEARNING_MIN_BASELINE_SAMPLES,
  LEARNING_MIN_SAMPLES_RECOMMENDATION,
  PLAN_VARIANTS,
  type LearningCandidateRow,
  type LearningEvidenceLevel,
  type LearningExperimentRow,
  type LearningInsightKind,
  type LearningInsightRow,
  type LearningOutcomeRow,
  type LearningStrategyRow,
  type PlanVariant,
  type StrategyComparison,
} from "./types";

interface QueryErrorLike {
  code?: string | null;
  message?: string;
}

async function safeRows<T>(
  query: PromiseLike<{ data: unknown; error: QueryErrorLike | null }>,
  label: string
): Promise<T[]> {
  try {
    const result = await query;
    if (result.error) {
      if (!isMissingTableError(result.error)) {
        console.error("LEARNING QUERY ERROR", label, result.error.code ?? "unknown");
      }
      return [];
    }
    return (result.data ?? []) as T[];
  } catch {
    console.error("LEARNING QUERY EXCEPTION", label);
    return [];
  }
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

// ---------------------------------------------------------------------------
// Outcome Ledger schreiben
// ---------------------------------------------------------------------------

export interface RecordLearningOutcomeInput {
  admin: SupabaseClient;
  userId: string;
  missionId: string;
  evaluationId?: string | null;
  eventKey?: string | null;
  userRating?: number | null;
  correctionNotes?: string | null;
  source?: "automatic" | "manual" | "feedback" | "executor";
}

export interface MissionMonitoringResult extends RegressionCheck {
  candidate_id: string;
  auto_rolled_back: boolean;
}

export interface LearningOutcomeLedgerInfo {
  outcome_id: string;
  revision: number;
  strategy_key: string;
  strategy_label: string;
  strategy_variant: string;
  structure_key: string;
  task_class: string;
  complexity: string;
  intent: string;
  task_type: string;
  candidate_id: string | null;
  strategy_compared: boolean;
}

export interface RecordLearningOutcomeResult {
  ok: boolean;
  created: boolean;
  outcome: LearningOutcomeRow | null;
  ledger: LearningOutcomeLedgerInfo | null;
  monitoring: MissionMonitoringResult | null;
  error?: string;
}

interface LoadedMissionEvaluation {
  mission: MissionRow;
  steps: MissionStepRow[];
  evaluations: MissionEvaluationRow[];
  usage: OutcomeUsageLike[];
  approvals: ApprovalRow[];
  auditEvents: AuditEventRow[];
  autonomyLevel: string;
  evaluation: LearningEvaluationResult;
}

async function loadMissionEvaluation(input: {
  admin: SupabaseClient;
  userId: string;
  missionId: string;
  userRating?: number | null;
  correctionNotes?: string | null;
  nowMs?: number;
}): Promise<LoadedMissionEvaluation | null> {
  const { admin, userId, missionId } = input;

  const { data: missionData, error: missionError } = await admin
    .from("missions")
    .select("*")
    .eq("id", missionId)
    .eq("user_id", userId)
    .maybeSingle();
  if (missionError || !missionData) return null;
  const mission = missionData as MissionRow;

  const [steps, evaluations, usageRows, approvals, auditEvents, profile] =
    await Promise.all([
      safeRows<MissionStepRow>(
        admin
          .from("mission_steps")
          .select("*")
          .eq("mission_id", mission.id)
          .eq("user_id", userId)
          .eq("plan_version", mission.active_plan_version)
          .order("step_order", { ascending: true }),
        "mission_steps"
      ),
      safeRows<MissionEvaluationRow>(
        admin
          .from("mission_evaluations")
          .select("*")
          .eq("mission_id", mission.id)
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(10),
        "mission_evaluations"
      ),
      safeRows<{
        model_slug: string | null;
        cost_eur: number | string;
        latency_ms: number | null;
        status: string;
      }>(
        admin
          .from("usage_costs")
          .select("model_slug, cost_eur, latency_ms, status")
          .eq("mission_id", mission.id)
          .eq("user_id", userId),
        "usage_costs"
      ),
      safeRows<ApprovalRow>(
        admin
          .from("approvals")
          .select("*")
          .eq("mission_id", mission.id)
          .eq("user_id", userId)
          .order("created_at", { ascending: true }),
        "approvals"
      ),
      safeRows<AuditEventRow>(
        admin
          .from("audit_events")
          .select("id, event_type")
          .eq("mission_id", mission.id)
          .eq("user_id", userId),
        "audit_events"
      ),
      safeRows<{ autonomy_level?: string }>(
        admin.from("profiles").select("autonomy_level").eq("id", userId).limit(1),
        "profiles"
      ),
    ]);

  const usage: OutcomeUsageLike[] =
    usageRows.length > 0
      ? usageRows.map((row) => ({
          cost_eur: row.cost_eur,
          latency_ms: row.latency_ms,
          model_slug: row.model_slug,
          status: row.status,
        }))
      : steps
          .filter((step) => Boolean(step.model_slug))
          .map((step) => {
            const output = step.output_json ?? {};
            return {
              cost_eur: toNumber(output.cost_eur) ?? 0,
              latency_ms:
                typeof output.latency_ms === "number" && output.latency_ms >= 0
                  ? output.latency_ms
                  : null,
              model_slug: step.model_slug,
              status: step.status === "completed" ? "success" : "error",
            };
          });

  const rawAutonomy = profile[0]?.autonomy_level;
  const autonomyLevel =
    rawAutonomy === "assisted" || rawAutonomy === "extended" || rawAutonomy === "controlled"
      ? rawAutonomy
      : "controlled";

  const evaluation = evaluateLearningDimensions({
    mission: {
      id: mission.id,
      goal: mission.goal,
      task_type: mission.task_type,
      cost_mode: mission.cost_mode,
      status: mission.status,
      created_at: mission.created_at,
      updated_at: mission.updated_at,
    },
    steps,
    evaluations: evaluations.map((row) => ({
      passed_checks: row.passed_checks,
      criteria_json: row.criteria_json,
      user_rating: row.user_rating,
      correction_notes: row.correction_notes,
    })),
    usage,
    approvals: approvals.map((approval) => ({
      id: approval.id,
      step_id: approval.step_id,
      action_type: approval.action_type,
      status: approval.status,
    })),
    auditEvents: auditEvents.map((event) => ({ event_type: event.event_type })),
    userRating: input.userRating ?? null,
    correctionNotes: input.correctionNotes ?? null,
    nowMs: input.nowMs,
  });

  return {
    mission,
    steps,
    evaluations,
    usage,
    approvals,
    auditEvents,
    autonomyLevel,
    evaluation,
  };
}

async function ensureStrategyRegistered(input: {
  admin: SupabaseClient;
  userId: string;
  descriptor: ReturnType<typeof buildStrategyDescriptor>;
  nowIso: string;
}): Promise<void> {
  const { admin, userId, descriptor, nowIso } = input;
  const { data: existing, error } = await admin
    .from("learning_strategies")
    .select("id")
    .eq("user_id", userId)
    .eq("strategy_key", descriptor.strategyKey)
    .maybeSingle();

  if (error) {
    if (!isMissingTableError(error)) {
      console.error("LEARNING STRATEGY LOAD ERROR", error.code ?? "unknown");
    }
    return;
  }

  const payload = {
    structure_key: descriptor.structureKey,
    label: descriptor.label,
    task_class: descriptor.taskClass,
    complexity: descriptor.complexity,
    intent: descriptor.intent,
    variant: descriptor.variant,
    definition_json: redactRecord(descriptor.definition, { maxDepth: 4, maxString: 160 }),
    last_seen_at: nowIso,
  };

  if (existing) {
    const { error: updateError } = await admin
      .from("learning_strategies")
      .update(payload)
      .eq("id", (existing as { id: string }).id);
    if (updateError) {
      console.error("LEARNING STRATEGY UPDATE ERROR", updateError.code ?? "unknown");
    }
    return;
  }

  const { error: insertError } = await admin.from("learning_strategies").insert({
    user_id: userId,
    strategy_key: descriptor.strategyKey,
    first_seen_at: nowIso,
    ...payload,
  });
  if (insertError) {
    console.error("LEARNING STRATEGY INSERT ERROR", insertError.code ?? "unknown");
  }
}

interface CreateInsightInput {
  admin: SupabaseClient;
  userId: string;
  insightKey: string;
  kind: LearningInsightKind;
  taskClass: string | null;
  complexity: LearningComplexity | null;
  intent: string | null;
  subjectKey: string;
  trend: "positive" | "negative" | "neutral";
  title: string;
  statement: string;
  origin: string;
  evidenceJson: Record<string, unknown>;
  evidenceLevel: LearningEvidenceLevel;
  dataOrigin: "real" | "synthetic";
  confidence?: number | null;
  nowMs?: number;
}

async function createInsightVersion(
  input: CreateInsightInput
): Promise<LearningInsightRow | null> {
  const { admin, userId, nowMs } = input;
  const now = nowMs ?? Date.now();
  const existing = await safeRows<Pick<LearningInsightRow, "id" | "insight_key" | "version" | "kind" | "status" | "task_class" | "complexity" | "intent" | "subject_key" | "trend" | "data_origin" | "created_at">>(
    admin
      .from("learning_insights")
      .select("id, insight_key, version, kind, status, task_class, complexity, intent, subject_key, trend, data_origin, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(500),
    "learning_insights"
  );

  const version = nextInsightVersion(existing, input.insightKey);
  const contradicting = findContradictingInsights(
    existing.filter((item) => item.insight_key !== input.insightKey),
    {
      kind: input.kind,
      subject_key: input.subjectKey,
      trend: input.trend,
      data_origin: input.dataOrigin,
    }
  );
  const validity = computeInsightValidity(input.evidenceLevel, now);
  const trust = trustLevelForEvidence(input.evidenceLevel, input.dataOrigin);

  const { data: inserted, error: insertError } = await admin
    .from("learning_insights")
    .insert({
      user_id: userId,
      insight_key: input.insightKey,
      version,
      kind: input.kind,
      status: "active",
      task_class: input.taskClass,
      complexity: input.complexity,
      intent: input.intent,
      scope: "user",
      subject_key: input.subjectKey.slice(0, 200),
      trend: input.trend,
      title: input.title.slice(0, 200),
      statement: input.statement.slice(0, 2000),
      origin: input.origin,
      evidence_json: redactRecord(input.evidenceJson, { maxDepth: 5, maxString: 500, maxArray: 30 }),
      evidence_level: input.evidenceLevel,
      data_origin: input.dataOrigin,
      confidence: input.confidence ?? null,
      trust_level: trust,
      valid_from: new Date(now).toISOString(),
      expires_at: validity.expires_at,
      recheck_at: validity.recheck_at,
      contradiction_flag: contradicting.length > 0,
      contradicts: contradicting[0]?.id ?? null,
    })
    .select("*")
    .single();

  if (insertError || !inserted) {
    console.error("LEARNING INSIGHT INSERT ERROR", insertError?.code ?? "unknown");
    return null;
  }

  const created = inserted as LearningInsightRow;

  // Vorversionen desselben Themas bleiben erhalten, werden aber als abgelöst markiert.
  const previousActiveIds = existing
    .filter(
      (item) =>
        item.insight_key === input.insightKey &&
        item.status === "active" &&
        item.id !== created.id
    )
    .map((item) => item.id);
  if (previousActiveIds.length > 0) {
    const { error: supersedeError } = await admin
      .from("learning_insights")
      .update({ status: "superseded", superseded_by: created.id })
      .in("id", previousActiveIds)
      .eq("user_id", userId);
    if (supersedeError) {
      console.error("LEARNING INSIGHT SUPERSEDE ERROR", supersedeError.code ?? "unknown");
    }
  }

  if (contradicting.length > 0) {
    const { error: flagError } = await admin
      .from("learning_insights")
      .update({ contradiction_flag: true })
      .in(
        "id",
        contradicting.map((item) => item.id)
      )
      .eq("user_id", userId);
    if (flagError) {
      console.error("LEARNING INSIGHT CONTRADICTION ERROR", flagError.code ?? "unknown");
    }
  }

  return created;
}

async function monitorActiveCandidate(input: {
  admin: SupabaseClient;
  userId: string;
  candidateId: string;
  group: { task_class: string; complexity: string; intent: string };
}): Promise<MissionMonitoringResult | null> {
  const { admin, userId, candidateId, group } = input;
  const { data: candidateData, error } = await admin
    .from("learning_candidates")
    .select("*")
    .eq("id", candidateId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !candidateData) return null;
  const candidate = candidateData as LearningCandidateRow;
  if (candidate.status !== "approved_active") return null;

  const outcomes = await safeRows<LearningOutcomeRow>(
    admin
      .from("learning_outcomes")
      .select("*")
      .eq("user_id", userId)
      .eq("task_class", group.task_class)
      .eq("complexity", group.complexity)
      .eq("intent", group.intent)
      .order("created_at", { ascending: false })
      .limit(2000),
    "learning_outcomes"
  );
  const latest = dedupeLatestOutcomes(outcomes);
  const post = latest.filter((row) => row.learning_candidate_id === candidate.id);
  const baselineRows = latest.filter(
    (row) =>
      row.strategy_key === candidate.baseline_strategy_key &&
      row.learning_candidate_id !== candidate.id
  );
  const baselineSuccessRate =
    baselineRows.length >= LEARNING_MIN_BASELINE_SAMPLES
      ? baselineRows.filter((row) => row.success).length / baselineRows.length
      : null;

  const regression = detectRegression({
    baselineSuccessRate,
    postOutcomes: post.map((row) => ({ success: row.success })),
  });

  if (regression.status === "regression") {
    const nowIso = new Date().toISOString();
    const reason = `Automatischer Rollback im Monitoring: ${regression.message}`.slice(0, 1000);
    const { error: updateError } = await admin
      .from("learning_candidates")
      .update({
        status: "rolled_back",
        rolled_back_at: nowIso,
        rollback_reason: reason,
      })
      .eq("id", candidate.id)
      .eq("user_id", userId);
    if (updateError) {
      console.error("LEARNING ROLLBACK UPDATE ERROR", updateError.code ?? "unknown");
    }
    if (candidate.insight_id) {
      await admin
        .from("learning_insights")
        .update({ status: "rolled_back" })
        .eq("id", candidate.insight_id)
        .eq("user_id", userId);
    }
    await writeAuditEvent(admin, {
      userId,
      actor: "policy",
      eventType: "learning.candidate_auto_rolled_back",
      payload: {
        candidate_id: candidate.id,
        strategy_group: group,
        baseline_strategy_key: candidate.baseline_strategy_key,
        candidate_strategy_key: candidate.candidate_strategy_key,
        monitoring: regression,
        reason,
        note: "Automatischer Rollback nur bei ausreichender Stichprobe und statistisch belegter Regression.",
      },
    });
    return { ...regression, candidate_id: candidate.id, auto_rolled_back: true };
  }

  return { ...regression, candidate_id: candidate.id, auto_rolled_back: false };
}

/**
 * Schreibt einen realen Missionsausgang append-only in das Outcome Ledger.
 * Idempotent über `event_key`; Korrekturen/Feedback erzeugen neue Revisionen.
 */
export async function recordLearningOutcome(
  input: RecordLearningOutcomeInput
): Promise<RecordLearningOutcomeResult> {
  const { admin, userId, missionId } = input;

  const loaded = await loadMissionEvaluation({
    admin,
    userId,
    missionId,
    userRating: input.userRating ?? null,
    correctionNotes: input.correctionNotes ?? null,
  });

  if (!loaded) {
    return {
      ok: false,
      created: false,
      outcome: null,
      ledger: null,
      monitoring: null,
      error: "Mission konnte für das Learning Ledger nicht geladen werden.",
    };
  }

  const { mission, steps, evaluation, autonomyLevel } = loaded;

  const existing = await safeRows<LearningOutcomeRow>(
    admin
      .from("learning_outcomes")
      .select("*")
      .eq("user_id", userId)
      .eq("mission_id", mission.id)
      .order("revision", { ascending: false }),
    "learning_outcomes"
  );

  const eventKey =
    input.eventKey?.trim() ||
    (input.evaluationId
      ? `ledger:${mission.id}:eval:${input.evaluationId}`
      : `ledger:${mission.id}:rev`);

  const duplicate = existing.find((row) => row.event_key === eventKey);
  if (duplicate) {
    const strategy = await safeRows<LearningStrategyRow>(
      admin
        .from("learning_strategies")
        .select("*")
        .eq("user_id", userId)
        .eq("strategy_key", duplicate.strategy_key)
        .limit(1),
      "learning_strategies"
    );
    return {
      ok: true,
      created: false,
      outcome: duplicate,
      ledger: {
        outcome_id: duplicate.id,
        revision: duplicate.revision,
        strategy_key: duplicate.strategy_key,
        strategy_label: strategy[0]?.label ?? duplicate.strategy_variant,
        strategy_variant: duplicate.strategy_variant,
        structure_key: duplicate.structure_key,
        task_class: duplicate.task_class,
        complexity: duplicate.complexity,
        intent: duplicate.intent,
        task_type: duplicate.task_type,
        candidate_id: duplicate.learning_candidate_id,
        strategy_compared: duplicate.strategy_variant !== "custom",
      },
      monitoring: null,
    };
  }

  const descriptor = buildStrategyDescriptor({
    taskType: mission.task_type,
    goal: mission.goal,
    steps: steps.map((step) => ({
      step_order: step.step_order,
      action_type: step.action_type,
      input_json: step.input_json,
      output_json: step.output_json,
      model_slug: step.model_slug,
    })),
    autonomyLevel,
  });

  // Kandidatenbezug nur akzeptieren, wenn er demselben Konto gehört.
  let candidateId: string | null = descriptor.candidateId;
  if (candidateId) {
    const { data: candidateData, error: candidateError } = await admin
      .from("learning_candidates")
      .select("id")
      .eq("id", candidateId)
      .eq("user_id", userId)
      .maybeSingle();
    if (candidateError || !candidateData) {
      if (candidateError && !isMissingTableError(candidateError)) {
        console.error("LEARNING CANDIDATE CHECK ERROR", candidateError.code ?? "unknown");
      }
      candidateId = null;
    }
  }

  const nowIso = new Date().toISOString();
  await ensureStrategyRegistered({ admin, userId, descriptor, nowIso });

  const goal = mission.goal.trim();
  const stepsSummary = steps.map((step) => ({
    step_order: step.step_order,
    action_type: step.action_type,
    status: step.status,
    model_slug: step.model_slug,
    attempt_count: step.attempt_count ?? 0,
    depends_on: Array.isArray(step.input_json?.depends_on)
      ? step.input_json.depends_on
      : [],
    parallel_group:
      typeof step.input_json?.parallel_group === "string"
        ? step.input_json.parallel_group
        : null,
    error_code:
      step.error_json && typeof step.error_json.code === "string"
        ? step.error_json.code
        : null,
  }));
  const approvalCounts = {
    total: loaded.approvals.length,
    approved: loaded.approvals.filter((a) => a.status === "approved").length,
    denied: loaded.approvals.filter((a) => a.status === "denied").length,
    pending: loaded.approvals.filter((a) => a.status === "pending").length,
    expired: loaded.approvals.filter((a) => a.status === "expired").length,
  };

  const outcomeStatus: "completed" | "failed" =
    mission.status === "completed" ? "completed" : "failed";

  const baseRow = {
    user_id: userId,
    mission_id: mission.id,
    evaluation_id: input.evaluationId ?? null,
    learning_candidate_id: candidateId,
    event_key: eventKey,
    task_type: (mission.task_type || "general").slice(0, 80),
    task_class: descriptor.taskClass,
    complexity: descriptor.complexity,
    intent: descriptor.intent,
    strategy_key: descriptor.strategyKey,
    structure_key: descriptor.structureKey,
    strategy_variant: descriptor.variant,
    goal_excerpt: goalExcerpt(goal),
    goal_hash: hashText(goal.toLowerCase().replace(/\s+/g, " ")),
    plan_version: Math.max(1, Number(mission.active_plan_version) || 1),
    autonomy_level: autonomyLevel,
    outcome_status: outcomeStatus,
    passed_checks: evaluation.passed_checks,
    success: evaluation.success,
    quality_score: evaluation.quality_score,
    cost_eur: evaluation.cost_eur ?? 0,
    duration_ms: Math.max(0, Math.round(evaluation.duration_ms)),
    retries: evaluation.retry_count,
    rework_count: evaluation.rework_count,
    user_correction_count: evaluation.user_correction_count,
    step_count: evaluation.total_steps,
    failed_step_count: evaluation.failed_steps,
    parallel: descriptor.parallel,
    models_json: descriptor.models,
    agents_json: descriptor.agents,
    tools_json: descriptor.tools,
    steps_json: redactValue(stepsSummary, { maxDepth: 3, maxString: 160, maxArray: 40 }),
    approvals_json: redactRecord(
      {
        ...approvalCounts,
        items: loaded.approvals.map((approval) => ({
          id: approval.id,
          step_id: approval.step_id,
          action_type: approval.action_type,
          status: approval.status,
          decided_at: approval.decided_at,
        })),
      },
      { maxDepth: 3, maxString: 120, maxArray: 40 }
    ),
    corrections_json: redactRecord(
      {
        user_rating: evaluation.user_rating,
        correction_present: evaluation.correction_notes_present,
        correction_excerpt: evaluation.correction_excerpt,
        source: input.source ?? "automatic",
      },
      { maxDepth: 3, maxString: 320 }
    ),
    dimensions_json: evaluation.dimensions,
    result_json: redactRecord(
      {
        insights: evaluation.insights,
        safety_compliance: evaluation.safety_compliance,
        safety_violations: evaluation.safety_violations,
        cost_measured: evaluation.cost_measured,
        avg_latency_ms: evaluation.avg_latency_ms,
        success_rate: evaluation.success_rate,
        completed_steps: evaluation.completed_steps,
        failed_steps: evaluation.failed_steps,
        skipped_steps: evaluation.skipped_steps,
        total_steps: evaluation.total_steps,
        source: input.source ?? "automatic",
      },
      { maxDepth: 4, maxString: 300, maxArray: 20 }
    ),
    evidence_origin: "real_mission",
  };

  let inserted: LearningOutcomeRow | null = null;
  let attempts = 0;
  let revision = existing.reduce((max, row) => Math.max(max, Number(row.revision) || 0), 0) + 1;

  while (attempts < 3 && !inserted) {
    const candidateKey =
      attempts === 0 || eventKey.includes(":rev") === false
        ? eventKey
        : `${eventKey}:r${revision}`;
    const { data, error } = await admin
      .from("learning_outcomes")
      .insert({ ...baseRow, event_key: candidateKey, revision })
      .select("*")
      .single();

    if (!error && data) {
      inserted = data as LearningOutcomeRow;
      break;
    }
    if (error && isMissingTableError(error)) {
      return {
        ok: false,
        created: false,
        outcome: null,
        ledger: null,
        monitoring: null,
        error: "Learning-Engine-Tabellen sind nicht verfügbar (Migration fehlt).",
      };
    }
    if (error && error.code === "23505") {
      attempts += 1;
      revision += 1;
      const { data: conflictRows } = await admin
        .from("learning_outcomes")
        .select("*")
        .eq("user_id", userId)
        .eq("event_key", eventKey)
        .maybeSingle();
      if (conflictRows) {
        const row = conflictRows as LearningOutcomeRow;
        return {
          ok: true,
          created: false,
          outcome: row,
          ledger: {
            outcome_id: row.id,
            revision: row.revision,
            strategy_key: row.strategy_key,
            strategy_label: row.strategy_variant,
            strategy_variant: row.strategy_variant,
            structure_key: row.structure_key,
            task_class: row.task_class,
            complexity: row.complexity,
            intent: row.intent,
            task_type: row.task_type,
            candidate_id: row.learning_candidate_id,
            strategy_compared: row.strategy_variant !== "custom",
          },
          monitoring: null,
        };
      }
      continue;
    }
    console.error("LEARNING OUTCOME INSERT ERROR", error?.code ?? "unknown");
    return {
      ok: false,
      created: false,
      outcome: null,
      ledger: null,
      monitoring: null,
      error: "Outcome konnte nicht im Learning Ledger gespeichert werden.",
    };
  }

  if (!inserted) {
    return {
      ok: false,
      created: false,
      outcome: null,
      ledger: null,
      monitoring: null,
      error: "Outcome konnte nicht im Learning Ledger gespeichert werden.",
    };
  }

  // Beobachteter Fakt zum Missionsausgang (Learning Memory, real, mandantengetrennt).
  await createInsightVersion({
    admin,
    userId,
    insightKey: `outcome_${hashText(mission.id).slice(0, 16)}`,
    kind: "observed_fact",
    taskClass: descriptor.taskClass,
    complexity: descriptor.complexity,
    intent: descriptor.intent,
    subjectKey: `mission:${mission.id}`,
    trend: evaluation.success ? "positive" : "negative",
    title: `Missionsausgang: ${descriptor.taskClass} (${evaluation.success ? "erfolgreich" : "nicht erfolgreich"})`,
    statement: `Beobachtet: Mission mit Strategie "${descriptor.label}" endete als ${outcomeStatus} (${evaluation.completed_steps}/${evaluation.total_steps} Schritte abgeschlossen, Qualitätswert ${evaluation.quality_score.toFixed(2)}). Revision ${inserted.revision}.`,
    origin: "outcome_ledger",
    evidenceJson: {
      outcome_id: inserted.id,
      mission_id: mission.id,
      revision: inserted.revision,
      strategy_key: descriptor.strategyKey,
      success: evaluation.success,
      quality_score: evaluation.quality_score,
    },
    evidenceLevel: "observed",
    dataOrigin: "real",
    confidence: null,
  });

  // Nutzerpräferenz aus Feedback/Korrektur (nur eigenes Konto, keine Übertragung).
  if (
    (input.source === "feedback" || input.source === "manual") &&
    (evaluation.user_rating !== null || evaluation.correction_notes_present)
  ) {
    const groupSubject = `preference:${descriptor.taskClass}|${descriptor.complexity}|${descriptor.intent}`;
    const rating = evaluation.user_rating;
    const trend: "positive" | "negative" | "neutral" =
      typeof rating === "number"
        ? rating >= 4
          ? "positive"
          : rating <= 2
            ? "negative"
            : "neutral"
        : evaluation.correction_notes_present
          ? "negative"
          : "neutral";
    await createInsightVersion({
      admin,
      userId,
      insightKey: `pref_${hashText(groupSubject).slice(0, 16)}`,
      kind: "user_preference",
      taskClass: descriptor.taskClass,
      complexity: descriptor.complexity,
      intent: descriptor.intent,
      subjectKey: groupSubject,
      trend,
      title: `Nutzerfeedback: ${descriptor.taskClass}`,
      statement: `Nutzerbewertung ${rating ?? "nicht angegeben"}/5${evaluation.correction_notes_present ? `; Korrekturhinweis: ${evaluation.correction_excerpt ?? "[redacted]"}` : ""}. Gilt ausschließlich für dieses Konto.`,
      origin: "mission_feedback",
      evidenceJson: {
        outcome_id: inserted.id,
        mission_id: mission.id,
        rating,
        correction_present: evaluation.correction_notes_present,
      },
      evidenceLevel: "observed",
      dataOrigin: "real",
      confidence: null,
    });
  }

  const monitoring = candidateId
    ? await monitorActiveCandidate({
        admin,
        userId,
        candidateId,
        group: {
          task_class: descriptor.taskClass,
          complexity: descriptor.complexity,
          intent: descriptor.intent,
        },
      })
    : null;

  return {
    ok: true,
    created: true,
    outcome: inserted,
    ledger: {
      outcome_id: inserted.id,
      revision: inserted.revision,
      strategy_key: descriptor.strategyKey,
      strategy_label: descriptor.label,
      strategy_variant: descriptor.variant,
      structure_key: descriptor.structureKey,
      task_class: descriptor.taskClass,
      complexity: descriptor.complexity,
      intent: descriptor.intent,
      task_type: descriptor.taskType,
      candidate_id: candidateId,
      strategy_compared: true,
    },
    monitoring,
  };
}

// ---------------------------------------------------------------------------
// Aktive Lernstrategie für Planung/Optimizer
// ---------------------------------------------------------------------------

export interface ActiveLearningStrategy {
  candidate_id: string;
  plan_variant: PlanVariant;
  label: string;
  task_class: string;
  complexity: LearningComplexity;
  intent: string;
  evidence_level: "measured" | "simulated";
  activated_at: string | null;
  baseline_strategy_key: string | null;
  candidate_strategy_key: string;
}

export async function getActiveLearningStrategy(input: {
  admin: SupabaseClient;
  userId: string;
  goal: string;
  taskType: string;
}): Promise<ActiveLearningStrategy | null> {
  const { admin, userId, goal, taskType } = input;
  const group = deriveComparisonGroup(taskType, goal);
  const { data, error } = await admin
    .from("learning_candidates")
    .select("*")
    .eq("user_id", userId)
    .eq("task_class", group.task_class)
    .eq("complexity", group.complexity)
    .eq("intent", group.intent)
    .eq("status", "approved_active")
    .order("activated_at", { ascending: false })
    .limit(5);

  if (error) {
    if (!isMissingTableError(error)) {
      console.error("LEARNING ACTIVE STRATEGY ERROR", error.code ?? "unknown");
    }
    return null;
  }

  for (const row of (data ?? []) as LearningCandidateRow[]) {
    const sanitized = sanitizeCandidateDefinition(row.definition_json);
    if (!sanitized.ok) continue;
    if (sanitized.definition.plan_variant !== row.variant) continue;
    if (!(PLAN_VARIANTS as readonly string[]).includes(sanitized.definition.plan_variant)) {
      continue;
    }
    return {
      candidate_id: row.id,
      plan_variant: sanitized.definition.plan_variant,
      label: row.label,
      task_class: row.task_class,
      complexity: row.complexity,
      intent: row.intent,
      evidence_level: row.evidence_level,
      activated_at: row.activated_at,
      baseline_strategy_key: row.baseline_strategy_key,
      candidate_strategy_key: row.candidate_strategy_key,
    };
  }
  return null;
}

export interface LearningPlanContext {
  active: ActiveLearningStrategy | null;
  group: { task_class: string; complexity: LearningComplexity; intent: string };
  context: string | null;
  insight_ids: string[];
}

export async function loadLearningPlanContext(input: {
  admin: SupabaseClient;
  userId: string;
  goal: string;
  taskType: string;
}): Promise<LearningPlanContext> {
  const { admin, userId, goal, taskType } = input;
  const group = deriveComparisonGroup(taskType, goal);
  const active = await getActiveLearningStrategy({ admin, userId, goal, taskType });

  const insights = await safeRows<LearningInsightRow>(
    admin
      .from("learning_insights")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(40),
    "learning_insights"
  );
  const nowMs = Date.now();
  const relevant = insights
    .filter((row) => {
      if (row.task_class && row.task_class !== group.task_class) return false;
      if (row.expires_at && new Date(row.expires_at).getTime() < nowMs) return false;
      return [
        "validated_recommendation",
        "statistical_finding",
        "user_preference",
        "hypothesis",
      ].includes(row.kind);
    })
    .slice(0, 3);

  const lines: string[] = [];
  if (active) {
    lines.push(
      `Aktive freigegebene Lernstrategie für ${active.task_class}/${active.complexity}/${active.intent}: Planvariante "${active.plan_variant}" (Kandidat ${active.candidate_id}, Evidenz ${active.evidence_level}).`
    );
  }
  for (const insight of relevant) {
    const originLabel = insight.data_origin === "synthetic" ? "synthetisch/simuliert" : "real";
    lines.push(
      `- [${insight.kind}, Evidenz ${insight.evidence_level}, Daten ${originLabel}] ${redactText(insight.statement, 320)}`
    );
  }
  if (lines.length > 0) {
    lines.push(
      "Hinweis: Erkenntnisse ändern nur den Planaufbau. Sicherheits-, Kosten-, Datenschutz- und Freigaberegeln bleiben unveränderlich; free_only bleibt harte Obergrenze."
    );
  }

  return {
    active,
    group,
    context: lines.length > 0 ? lines.join("\n") : null,
    insight_ids: relevant.map((row) => row.id),
  };
}

// ---------------------------------------------------------------------------
// Experimente (synthetisch, deterministisch, offline)
// ---------------------------------------------------------------------------

export interface BenchmarkExperimentServiceInput {
  admin: SupabaseClient;
  userId: string;
  group: { task_class: string; complexity: LearningComplexity; intent: string };
  candidateVariant: PlanVariant;
  baselineVariant?: PlanVariant;
  autonomyLevel?: string;
  costMode: CostMode;
  catalog: ModelInfo[];
  evidence?: ModelEvidence[];
  policies?: PolicyRule[];
  requireEuOrZeroRetention?: boolean;
}

export interface BenchmarkExperimentServiceResult {
  ok: boolean;
  error?: string;
  experiment: LearningExperimentRow | null;
  candidate: LearningCandidateRow | null;
  insight: LearningInsightRow | null;
  decision: ReturnType<typeof evaluateSimulatedAdoption> | null;
  result: BenchmarkExperimentResult | null;
}

export async function runAndStoreBenchmarkExperiment(
  input: BenchmarkExperimentServiceInput
): Promise<BenchmarkExperimentServiceResult> {
  const { admin, userId, group } = input;
  const baselineVariant: PlanVariant = input.baselineVariant ?? "balanced";
  if (baselineVariant === input.candidateVariant) {
    return {
      ok: false,
      error: "Baseline- und Kandidatenvariante müssen sich unterscheiden.",
      experiment: null,
      candidate: null,
      insight: null,
      decision: null,
      result: null,
    };
  }

  const result = runBenchmarkExperiment({
    taskClass: group.task_class,
    complexity: group.complexity,
    intent: group.intent,
    autonomyLevel: input.autonomyLevel,
    costMode: input.costMode,
    catalog: input.catalog,
    evidence: input.evidence,
    policies: input.policies,
    requireEuOrZeroRetention: input.requireEuOrZeroRetention,
    baselineVariant,
    candidateVariant: input.candidateVariant,
  });

  const status = result.case_count >= 5 ? "completed" : "insufficient_data";
  const { data: experimentData, error: experimentError } = await admin
    .from("learning_experiments")
    .insert({
      user_id: userId,
      name: `Synthetischer Benchmark ${baselineVariant} → ${input.candidateVariant} (${group.task_class}/${group.complexity}/${group.intent})`,
      kind: "synthetic_benchmark",
      status,
      task_class: group.task_class,
      complexity: group.complexity,
      intent: group.intent,
      origin: "synthetic_benchmark",
      evidence_level: "simulated",
      baseline_variant: baselineVariant,
      candidate_variant: input.candidateVariant,
      baseline_strategy_key: result.baseline.strategy_key,
      candidate_strategy_key: result.candidate.strategy_key,
      baseline_label: result.baseline.label,
      candidate_label: result.candidate.label,
      case_count: result.case_count,
      baseline_score: result.baseline.score,
      candidate_score: result.candidate.score,
      comparison_json: redactRecord(
        {
          ...result.comparison,
          no_external_actions: true,
          synthetic_cases: true,
          cases: result.cases.map((caseItem) => ({
            case_key: caseItem.case_key,
            goal_excerpt: caseItem.goal_excerpt,
            baseline_score: caseItem.baseline_score,
            candidate_score: caseItem.candidate_score,
            baseline_step_count: caseItem.baseline_step_count,
            candidate_step_count: caseItem.candidate_step_count,
            baseline_failed_checks: caseItem.baseline_checks
              .filter((check) => !check.passed)
              .map((check) => check.key),
            candidate_failed_checks: caseItem.candidate_checks
              .filter((check) => !check.passed)
              .map((check) => check.key),
          })),
        },
        { maxDepth: 5, maxString: 400, maxArray: 30 }
      ),
      config_json: {
        deterministic: true,
        offline_only: true,
        no_external_actions: true,
        synthetic_cases: true,
        cost_mode: input.costMode,
        autonomy_level: input.autonomyLevel ?? "controlled",
        planner: "generateRecommendation",
      },
    })
    .select("*")
    .single();

  if (experimentError || !experimentData) {
    console.error("LEARNING EXPERIMENT INSERT ERROR", experimentError?.code ?? "unknown");
    return {
      ok: false,
      error: isMissingTableError(experimentError)
        ? "Learning-Engine-Tabellen sind nicht verfügbar (Migration fehlt)."
        : "Experiment konnte nicht gespeichert werden.",
      experiment: null,
      candidate: null,
      insight: null,
      decision: null,
      result: null,
    };
  }

  const experiment = experimentData as LearningExperimentRow;
  const decision = evaluateSimulatedAdoption({
    status: experiment.status,
    case_count: result.case_count,
    baseline_score: result.baseline.score,
    candidate_score: result.candidate.score,
    evidence_level: "simulated",
  });

  // Aktiver Kandidat derselben Variante bleibt unangetastet (keine automatische Änderung).
  const { data: activeSame } = await admin
    .from("learning_candidates")
    .select("*")
    .eq("user_id", userId)
    .eq("task_class", group.task_class)
    .eq("complexity", group.complexity)
    .eq("intent", group.intent)
    .eq("variant", input.candidateVariant)
    .eq("candidate_strategy_key", result.candidate.strategy_key)
    .eq("status", "approved_active")
    .limit(1)
    .maybeSingle();

  let candidate: LearningCandidateRow | null = null;

  if (activeSame) {
    candidate = activeSame as LearningCandidateRow;
  } else {
    const candidatePayload = {
      task_class: group.task_class,
      complexity: group.complexity,
      intent: group.intent,
      variant: input.candidateVariant,
      candidate_strategy_key: result.candidate.strategy_key,
      structure_key: result.candidate.structure_key,
      baseline_strategy_key: result.baseline.strategy_key,
      label: result.candidate.label,
      definition_json: { plan_variant: input.candidateVariant },
      status: decision.decision,
      evidence_level: "simulated",
      evidence_json: {
        experiment_id: experiment.id,
        origin: "synthetic_benchmark",
        synthetic: true,
        case_count: result.case_count,
        baseline_score: result.baseline.score,
        candidate_score: result.candidate.score,
        improvement: result.comparison.improvement,
        eligible: decision.eligible,
        reasons: decision.reasons,
        note: "Simulierter Offline-Benchmark; keine Messung an realen Missionen.",
      },
      improvement_json: {
        baseline_score: result.baseline.score,
        candidate_score: result.candidate.score,
        improvement: result.comparison.improvement,
      },
      experiment_id: experiment.id,
    };

    const { data: existingCandidate } = await admin
      .from("learning_candidates")
      .select("id")
      .eq("user_id", userId)
      .eq("task_class", group.task_class)
      .eq("complexity", group.complexity)
      .eq("intent", group.intent)
      .eq("variant", input.candidateVariant)
      .eq("candidate_strategy_key", result.candidate.strategy_key)
      .in("status", ["recommended", "candidate", "rejected"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingCandidate) {
      const { data: updated, error: updateError } = await admin
        .from("learning_candidates")
        .update(candidatePayload)
        .eq("id", (existingCandidate as { id: string }).id)
        .eq("user_id", userId)
        .select("*")
        .single();
      if (updateError || !updated) {
        console.error("LEARNING CANDIDATE UPDATE ERROR", updateError?.code ?? "unknown");
      } else {
        candidate = updated as LearningCandidateRow;
      }
    } else {
      const { data: inserted, error: insertError } = await admin
        .from("learning_candidates")
        .insert({ user_id: userId, ...candidatePayload })
        .select("*")
        .single();
      if (insertError || !inserted) {
        console.error("LEARNING CANDIDATE INSERT ERROR", insertError?.code ?? "unknown");
      } else {
        candidate = inserted as LearningCandidateRow;
      }
    }
  }

  const improvement = result.comparison.improvement;
  const subjectKey = comparisonSubjectKey(
    { task_class: group.task_class, complexity: group.complexity, intent: group.intent },
    result.baseline.strategy_key,
    result.candidate.strategy_key
  );
  const insight = await createInsightVersion({
    admin,
    userId,
    insightKey: `bench_${hashObject({
      group,
      baseline: result.baseline.strategy_key,
      candidate: result.candidate.strategy_key,
    })}`,
    kind: "hypothesis",
    taskClass: group.task_class,
    complexity: group.complexity,
    intent: group.intent,
    subjectKey,
    trend: improvement > 0 ? "positive" : improvement < 0 ? "negative" : "neutral",
    title: `Synthetischer Benchmark: ${input.candidateVariant} vs. ${baselineVariant} (${group.task_class})`,
    statement: `Simuliert, nicht empirisch gemessen: Kandidat "${input.candidateVariant}" erreicht ${result.candidate.score.toFixed(3)} gegenüber Baseline "${baselineVariant}" ${result.baseline.score.toFixed(3)} über ${result.case_count} synthetische Testfälle (Verbesserung ${improvement >= 0 ? "+" : ""}${improvement.toFixed(3)}). Status: ${decision.decision}. Keine externen Aktionen, keine produktiven Kennzahlen.`,
    origin: "learning_experiment:synthetic_benchmark",
    evidenceJson: {
      experiment_id: experiment.id,
      candidate_id: candidate?.id ?? null,
      synthetic: true,
      no_external_actions: true,
      group,
      baseline_variant: baselineVariant,
      candidate_variant: input.candidateVariant,
      baseline_strategy_key: result.baseline.strategy_key,
      candidate_strategy_key: result.candidate.strategy_key,
      baseline_score: result.baseline.score,
      candidate_score: result.candidate.score,
      improvement,
      case_count: result.case_count,
      decision: decision.decision,
      reasons: decision.reasons,
    },
    evidenceLevel: "simulated",
    dataOrigin: "synthetic",
    confidence: null,
  });

  if (candidate && insight && candidate.insight_id !== insight.id) {
    const { error: linkError } = await admin
      .from("learning_candidates")
      .update({ insight_id: insight.id })
      .eq("id", candidate.id)
      .eq("user_id", userId);
    if (linkError) {
      console.error("LEARNING CANDIDATE LINK ERROR", linkError.code ?? "unknown");
    } else {
      candidate = { ...candidate, insight_id: insight.id };
    }
  }

  await writeAuditEvent(admin, {
    userId,
    actor: "optimizer",
    eventType: "learning.experiment_completed",
    payload: {
      experiment_id: experiment.id,
      kind: "synthetic_benchmark",
      origin: "synthetic_benchmark",
      evidence_level: "simulated",
      group,
      baseline_variant: baselineVariant,
      candidate_variant: input.candidateVariant,
      case_count: result.case_count,
      baseline_score: result.baseline.score,
      candidate_score: result.candidate.score,
      decision: decision.decision,
      candidate_id: candidate?.id ?? null,
      insight_id: insight?.id ?? null,
      note: "Deterministischer Offline-Benchmark ohne externe Aktionen; keine produktiven Kennzahlen.",
    },
  });

  return {
    ok: true,
    experiment,
    candidate,
    insight,
    decision,
    result,
  };
}

// ---------------------------------------------------------------------------
// Messvergleich realer Outcomes
// ---------------------------------------------------------------------------

export interface StrategyComparisonServiceInput {
  admin: SupabaseClient;
  userId: string;
  group: { task_class: string; complexity: LearningComplexity; intent: string };
  baselineStrategyKey: string;
  candidateStrategyKey: string;
}

export interface StrategyComparisonServiceResult {
  ok: boolean;
  error?: string;
  comparison: StrategyComparison | null;
  candidate: LearningCandidateRow | null;
  insight: LearningInsightRow | null;
  decision: ReturnType<typeof evaluateMeasuredAdoption> | null;
}

async function loadGroupOutcomes(input: {
  admin: SupabaseClient;
  userId: string;
  group: { task_class: string; complexity: LearningComplexity; intent: string };
}): Promise<LearningOutcomeRow[]> {
  return safeRows<LearningOutcomeRow>(
    input.admin
      .from("learning_outcomes")
      .select("*")
      .eq("user_id", input.userId)
      .eq("task_class", input.group.task_class)
      .eq("complexity", input.group.complexity)
      .eq("intent", input.group.intent)
      .order("created_at", { ascending: false })
      .limit(5000),
    "learning_outcomes"
  );
}

async function loadStrategyLabels(
  admin: SupabaseClient,
  userId: string
): Promise<Record<string, string>> {
  const strategies = await safeRows<LearningStrategyRow>(
    admin
      .from("learning_strategies")
      .select("strategy_key, label")
      .eq("user_id", userId)
      .limit(500),
    "learning_strategies"
  );
  const labels: Record<string, string> = {};
  for (const row of strategies) labels[row.strategy_key] = row.label;
  return labels;
}

export async function compareStrategiesAndStore(
  input: StrategyComparisonServiceInput
): Promise<StrategyComparisonServiceResult> {
  const { admin, userId, group } = input;
  const outcomes = await loadGroupOutcomes({ admin, userId, group });
  const labels = await loadStrategyLabels(admin, userId);

  const baseline =
    findStrategyStats(outcomes, group, input.baselineStrategyKey, labels) ??
    emptyStrategyStats({
      strategy_key: input.baselineStrategyKey,
      variant: "custom",
      label: labels[input.baselineStrategyKey],
      task_class: group.task_class,
      complexity: group.complexity,
      intent: group.intent,
    });
  const candidateStats =
    findStrategyStats(outcomes, group, input.candidateStrategyKey, labels) ??
    emptyStrategyStats({
      strategy_key: input.candidateStrategyKey,
      variant: "custom",
      label: labels[input.candidateStrategyKey],
      task_class: group.task_class,
      complexity: group.complexity,
      intent: group.intent,
    });

  const comparison = computeStrategyComparison(baseline, candidateStats);
  const decision = evaluateMeasuredAdoption(comparison);

  let candidate: LearningCandidateRow | null = null;
  let insight: LearningInsightRow | null = null;

  if (comparison.sufficient) {
    const subjectKey = comparisonSubjectKey(
      group,
      input.baselineStrategyKey,
      input.candidateStrategyKey
    );
    const statement = `Gemessen an realen Missionen (keine synthetischen Daten): ${comparison.message} Kandidat n=${candidateStats.n}, Baseline n=${baseline.n}.`;
    insight = await createInsightVersion({
      admin,
      userId,
      insightKey: `cmp_${hashObject({
        group,
        baseline: input.baselineStrategyKey,
        candidate: input.candidateStrategyKey,
      })}`,
      kind: "statistical_finding",
      taskClass: group.task_class,
      complexity: group.complexity,
      intent: group.intent,
      subjectKey,
      trend: trendForVerdict(comparison.verdict),
      title: `Messvergleich: ${candidateStats.variant} vs. ${baseline.variant} (${group.task_class})`,
      statement,
      origin: "outcome_ledger:measured_comparison",
      evidenceJson: {
        verdict: comparison.verdict,
        sufficient: comparison.sufficient,
        message: comparison.message,
        reasons: comparison.reasons,
        deltas: comparison.deltas,
        criteria: comparison.criteria,
        baseline: {
          strategy_key: baseline.strategy_key,
          n: baseline.n,
          successes: baseline.successes,
          success_rate: baseline.success_rate,
          avg_quality: baseline.avg_quality,
          avg_cost_eur: baseline.avg_cost_eur,
          avg_latency_ms: baseline.avg_latency_ms,
        },
        candidate: {
          strategy_key: candidateStats.strategy_key,
          n: candidateStats.n,
          successes: candidateStats.successes,
          success_rate: candidateStats.success_rate,
          avg_quality: candidateStats.avg_quality,
          avg_cost_eur: candidateStats.avg_cost_eur,
          avg_latency_ms: candidateStats.avg_latency_ms,
        },
      },
      evidenceLevel: "measured",
      dataOrigin: "real",
      confidence: comparison.verdict === "inconclusive" ? null : 0.95,
    });

    const variant: PlanVariant = (PLAN_VARIANTS as readonly string[]).includes(
      candidateStats.variant
    )
      ? (candidateStats.variant as PlanVariant)
      : "balanced";

    if ((PLAN_VARIANTS as readonly string[]).includes(candidateStats.variant)) {
      const candidatePayload = {
        task_class: group.task_class,
        complexity: group.complexity,
        intent: group.intent,
        variant,
        candidate_strategy_key: candidateStats.strategy_key,
        structure_key: candidateStats.structure_key,
        baseline_strategy_key: baseline.strategy_key,
        label: candidateStats.label,
        definition_json: { plan_variant: variant },
        status: decision.decision,
        evidence_level: "measured",
        evidence_json: {
          verdict: comparison.verdict,
          sufficient: comparison.sufficient,
          message: comparison.message,
          reasons: comparison.reasons,
          deltas: comparison.deltas,
          criteria: comparison.criteria,
          baseline_n: baseline.n,
          candidate_n: candidateStats.n,
          baseline_success_rate: baseline.success_rate,
          candidate_success_rate: candidateStats.success_rate,
          origin: "real_outcomes",
          synthetic: false,
        },
        improvement_json: comparison.deltas,
        insight_id: insight?.id ?? null,
      };

      const { data: existingCandidate } = await admin
        .from("learning_candidates")
        .select("id, status")
        .eq("user_id", userId)
        .eq("task_class", group.task_class)
        .eq("complexity", group.complexity)
        .eq("intent", group.intent)
        .eq("variant", variant)
        .eq("candidate_strategy_key", candidateStats.strategy_key)
        .in("status", ["recommended", "candidate", "rejected"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingCandidate) {
        const { data: updated, error: updateError } = await admin
          .from("learning_candidates")
          .update(candidatePayload)
          .eq("id", (existingCandidate as { id: string }).id)
          .eq("user_id", userId)
          .select("*")
          .single();
        if (updateError || !updated) {
          console.error("LEARNING CANDIDATE UPDATE ERROR", updateError?.code ?? "unknown");
        } else {
          candidate = updated as LearningCandidateRow;
        }
      } else {
        const { data: inserted, error: insertError } = await admin
          .from("learning_candidates")
          .insert({
            user_id: userId,
            ...candidatePayload,
            experiment_id: null,
          })
          .select("*")
          .single();
        if (insertError || !inserted) {
          console.error("LEARNING CANDIDATE INSERT ERROR", insertError?.code ?? "unknown");
        } else {
          candidate = inserted as LearningCandidateRow;
        }
      }
    }
  }

  await writeAuditEvent(admin, {
    userId,
    actor: "policy",
    eventType: "learning.comparison_computed",
    payload: {
      group,
      baseline_strategy_key: input.baselineStrategyKey,
      candidate_strategy_key: input.candidateStrategyKey,
      baseline_n: baseline.n,
      candidate_n: candidateStats.n,
      sufficient: comparison.sufficient,
      verdict: comparison.verdict,
      message: comparison.message,
      candidate_id: candidate?.id ?? null,
      insight_id: insight?.id ?? null,
      note: "Vergleich ausschließlich bei gleicher Aufgabenklasse, Komplexität und gleichem Intent; reale Outcomes.",
    },
  });

  return { ok: true, comparison, candidate, insight, decision };
}

// ---------------------------------------------------------------------------
// Policy Controller: Freigabe / Rollback / Monitoring
// ---------------------------------------------------------------------------

export type CandidateActionFailure = {
  ok: false;
  status: number;
  error: string;
  extra?: Record<string, unknown>;
};

export type ApproveCandidateResult =
  | {
      ok: true;
      candidate: LearningCandidateRow;
      insight: LearningInsightRow | null;
      supersededCandidateIds: string[];
    }
  | CandidateActionFailure;

export async function approveLearningCandidate(input: {
  admin: SupabaseClient;
  userId: string;
  candidateId: string;
  confirm: boolean;
}): Promise<ApproveCandidateResult> {
  const { admin, userId, candidateId, confirm } = input;
  if (confirm !== true) {
    return {
      ok: false,
      status: 400,
      error: "Explizite Bestätigung erforderlich (confirm: true). Freigaben erfolgen ausschließlich durch den angemeldeten Nutzer.",
    };
  }

  const { data: candidateData, error: candidateError } = await admin
    .from("learning_candidates")
    .select("*")
    .eq("id", candidateId)
    .eq("user_id", userId)
    .maybeSingle();
  if (candidateError) {
    if (isMissingTableError(candidateError)) {
      return {
        ok: false,
        status: 503,
        error: "Learning-Engine-Tabellen sind nicht verfügbar (Migration fehlt).",
      };
    }
    return { ok: false, status: 500, error: "Kandidat konnte nicht geladen werden." };
  }
  if (!candidateData) {
    return { ok: false, status: 404, error: "Strategie-Kandidat nicht gefunden." };
  }
  const candidate = candidateData as LearningCandidateRow;

  if (candidate.status === "approved_active") {
    return { ok: true, candidate, insight: null, supersededCandidateIds: [] };
  }
  if (candidate.status !== "recommended" && candidate.status !== "candidate") {
    return {
      ok: false,
      status: 409,
      error: `Nur empfohlene Kandidaten können freigegeben werden (aktueller Status: ${candidate.status}).`,
    };
  }

  // Sicherheitsinvarianten: Die Learning Engine darf nur den Planaufbau ändern.
  const sanitized = sanitizeCandidateDefinition(candidate.definition_json);
  if (!sanitized.ok) {
    return { ok: false, status: 422, error: sanitized.error };
  }
  if (sanitized.definition.plan_variant !== candidate.variant) {
    return {
      ok: false,
      status: 422,
      error: "Kandidatendefinition und Variante stimmen nicht überein.",
    };
  }
  const invariants = validateCandidateSafetyInvariants({
    definition: candidate.definition_json,
    effectiveCostMode: getCostMode(process.env),
  });
  if (!invariants.ok) {
    return {
      ok: false,
      status: 422,
      error: invariants.reasons.join(" "),
      extra: { reasons: invariants.reasons },
    };
  }

  // Evidenz serverseitig erneut prüfen – keine Freigabe allein auf Behauptungen.
  if (candidate.evidence_level === "simulated") {
    if (!candidate.experiment_id) {
      return {
        ok: false,
        status: 422,
        error: "Simulierte Evidenz ohne zugehöriges Experiment kann nicht freigegeben werden.",
      };
    }
    const { data: experimentData, error: experimentError } = await admin
      .from("learning_experiments")
      .select("*")
      .eq("id", candidate.experiment_id)
      .eq("user_id", userId)
      .maybeSingle();
    if (experimentError || !experimentData) {
      return {
        ok: false,
        status: 422,
        error: "Zugehöriges Experiment nicht gefunden.",
      };
    }
    const experiment = experimentData as LearningExperimentRow;
    if (experiment.origin !== "synthetic_benchmark") {
      return {
        ok: false,
        status: 422,
        error: "Simulierte Evidenz muss aus einem synthetischen Offline-Benchmark stammen.",
      };
    }
    const check = evaluateSimulatedAdoption({
      status: experiment.status,
      case_count: experiment.case_count,
      baseline_score: experiment.baseline_score,
      candidate_score: experiment.candidate_score,
      evidence_level: experiment.evidence_level,
    });
    if (!check.eligible) {
      return {
        ok: false,
        status: 422,
        error: `Evidenzprüfung fehlgeschlagen: ${check.reasons.join(" ")}`,
        extra: { reasons: check.reasons },
      };
    }
  } else if (candidate.evidence_level === "measured") {
    const stored = (candidate.evidence_json ?? {}) as Record<string, unknown>;
    if (stored.verdict !== "candidate_better" || stored.sufficient !== true) {
      return {
        ok: false,
        status: 422,
        error: "Gemessene Evidenz belegt keinen belastbaren Vorteil des Kandidaten.",
      };
    }
    const baselineKey = candidate.baseline_strategy_key;
    if (!baselineKey) {
      return {
        ok: false,
        status: 422,
        error: "Baseline-Strategie fehlt für die gemessene Evidenzprüfung.",
      };
    }
    const outcomes = await loadGroupOutcomes({
      admin,
      userId,
      group: {
        task_class: candidate.task_class,
        complexity: candidate.complexity,
        intent: candidate.intent,
      },
    });
    const labels = await loadStrategyLabels(admin, userId);
    const group = {
      task_class: candidate.task_class,
      complexity: candidate.complexity,
      intent: candidate.intent,
    };
    const baseline =
      findStrategyStats(outcomes, group, baselineKey, labels) ??
      emptyStrategyStats({
        strategy_key: baselineKey,
        variant: "custom",
        task_class: group.task_class,
        complexity: group.complexity,
        intent: group.intent,
      });
    const candidateStats =
      findStrategyStats(outcomes, group, candidate.candidate_strategy_key, labels) ??
      emptyStrategyStats({
        strategy_key: candidate.candidate_strategy_key,
        variant: "custom",
        task_class: group.task_class,
        complexity: group.complexity,
        intent: group.intent,
      });
    const comparison = computeStrategyComparison(baseline, candidateStats);
    if (!comparison.sufficient || comparison.verdict !== "candidate_better") {
      return {
        ok: false,
        status: 422,
        error: `Erneute Evidenzprüfung fehlgeschlagen: ${comparison.message}`,
      };
    }
  } else {
    return {
      ok: false,
      status: 422,
      error: "Unbekanntes Evidenzniveau für eine Strategiefreigabe.",
    };
  }

  const nowIso = new Date().toISOString();

  // Vorherige aktive Strategie derselben Gruppe wird abgelöst (nicht gelöscht).
  const { data: activeRows } = await admin
    .from("learning_candidates")
    .select("id")
    .eq("user_id", userId)
    .eq("task_class", candidate.task_class)
    .eq("complexity", candidate.complexity)
    .eq("intent", candidate.intent)
    .eq("status", "approved_active")
    .neq("id", candidate.id);

  const supersededCandidateIds = ((activeRows ?? []) as Array<{ id: string }>).map(
    (row) => row.id
  );
  if (supersededCandidateIds.length > 0) {
    const { error: supersedeError } = await admin
      .from("learning_candidates")
      .update({ status: "superseded" })
      .in("id", supersededCandidateIds)
      .eq("user_id", userId);
    if (supersedeError) {
      console.error("LEARNING CANDIDATE SUPERSEDE ERROR", supersedeError.code ?? "unknown");
    }
  }

  const { data: updated, error: updateError } = await admin
    .from("learning_candidates")
    .update({
      status: "approved_active",
      approved_by: userId,
      approved_at: nowIso,
      activated_at: nowIso,
    })
    .eq("id", candidate.id)
    .eq("user_id", userId)
    .select("*")
    .single();

  if (updateError || !updated) {
    console.error("LEARNING CANDIDATE APPROVE ERROR", updateError?.code ?? "unknown");
    return { ok: false, status: 500, error: "Kandidat konnte nicht aktiviert werden." };
  }
  const approved = updated as LearningCandidateRow;

  const subjectKey = comparisonSubjectKey(
    {
      task_class: approved.task_class,
      complexity: approved.complexity,
      intent: approved.intent,
    },
    approved.baseline_strategy_key ?? "baseline",
    approved.candidate_strategy_key
  );
  const evidenceLabel =
    approved.evidence_level === "measured"
      ? "gemessene reale Missions-Outcomes"
      : "simulierter Offline-Benchmark (keine empirische Messung an realen Missionen)";
  const insight = await createInsightVersion({
    admin,
    userId,
    insightKey: `rec_${hashObject({
      group: {
        task_class: approved.task_class,
        complexity: approved.complexity,
        intent: approved.intent,
      },
      candidate_key: approved.candidate_strategy_key,
      variant: approved.variant,
    })}`,
    kind: "validated_recommendation",
    taskClass: approved.task_class,
    complexity: approved.complexity,
    intent: approved.intent,
    subjectKey,
    trend: "positive",
    title: `Freigegebene Lernstrategie: ${approved.variant} (${approved.task_class})`,
    statement: `Vom Nutzer explizit freigegeben am ${nowIso} für ${approved.task_class}/${approved.complexity}/${approved.intent}: Planvariante "${approved.variant}". Grundlage: ${evidenceLabel}. Sicherheits-, Kosten-, Datenschutz- und Freigaberegeln bleiben unverändert; Rollback jederzeit möglich.`,
    origin: "policy_controller:user_approval",
    evidenceJson: {
      candidate_id: approved.id,
      experiment_id: approved.experiment_id,
      evidence_level: approved.evidence_level,
      data_origin: approved.evidence_level === "measured" ? "real" : "synthetic",
      baseline_strategy_key: approved.baseline_strategy_key,
      candidate_strategy_key: approved.candidate_strategy_key,
      approved_by: userId,
      approved_at: nowIso,
      explicit_confirmation: true,
      safety_invariants: "cost_mode, autonomy, policies, approvals, privacy remain unchanged",
    },
    evidenceLevel: approved.evidence_level === "measured" ? "measured" : "simulated",
    dataOrigin: approved.evidence_level === "measured" ? "real" : "synthetic",
    confidence: approved.evidence_level === "measured" ? 0.95 : null,
  });

  if (insight) {
    const { error: linkError } = await admin
      .from("learning_candidates")
      .update({ insight_id: insight.id })
      .eq("id", approved.id)
      .eq("user_id", userId);
    if (linkError) {
      console.error("LEARNING CANDIDATE LINK ERROR", linkError.code ?? "unknown");
    }
  }

  await writeAuditEvent(admin, {
    userId,
    actor: "user",
    eventType: "learning.candidate_approved",
    payload: {
      candidate_id: approved.id,
      group: {
        task_class: approved.task_class,
        complexity: approved.complexity,
        intent: approved.intent,
      },
      variant: approved.variant,
      candidate_strategy_key: approved.candidate_strategy_key,
      baseline_strategy_key: approved.baseline_strategy_key,
      evidence_level: approved.evidence_level,
      approved_by: userId,
      explicit_confirmation: true,
      superseded_candidate_ids: supersededCandidateIds,
      insight_id: insight?.id ?? null,
      note: "Freigabe durch angemeldeten Nutzer mit expliziter Bestätigung; keine automatische Modellfreigabe. Regeln unverändert.",
    },
  });

  return {
    ok: true,
    candidate: insight ? { ...approved, insight_id: insight.id } : approved,
    insight,
    supersededCandidateIds,
  };
}

export type RollbackCandidateResult =
  | {
      ok: true;
      candidate: LearningCandidateRow;
      message: string;
    }
  | CandidateActionFailure;

export async function rollbackLearningCandidate(input: {
  admin: SupabaseClient;
  userId: string;
  candidateId: string;
  reason?: string | null;
}): Promise<RollbackCandidateResult> {
  const { admin, userId, candidateId } = input;
  const { data: candidateData, error: candidateError } = await admin
    .from("learning_candidates")
    .select("*")
    .eq("id", candidateId)
    .eq("user_id", userId)
    .maybeSingle();
  if (candidateError) {
    if (isMissingTableError(candidateError)) {
      return {
        ok: false,
        status: 503,
        error: "Learning-Engine-Tabellen sind nicht verfügbar (Migration fehlt).",
      };
    }
    return { ok: false, status: 500, error: "Kandidat konnte nicht geladen werden." };
  }
  if (!candidateData) {
    return { ok: false, status: 404, error: "Strategie-Kandidat nicht gefunden." };
  }
  const candidate = candidateData as LearningCandidateRow;
  if (candidate.status !== "approved_active") {
    return {
      ok: false,
      status: 409,
      error: `Nur aktive Strategien können zurückgerollt werden (aktueller Status: ${candidate.status}).`,
    };
  }

  const nowIso = new Date().toISOString();
  const reason =
    typeof input.reason === "string" && input.reason.trim().length > 0
      ? redactText(input.reason.trim(), 1000)
      : "Manueller Rollback durch Nutzer.";

  const { data: updated, error: updateError } = await admin
    .from("learning_candidates")
    .update({
      status: "rolled_back",
      rolled_back_at: nowIso,
      rollback_reason: reason,
    })
    .eq("id", candidate.id)
    .eq("user_id", userId)
    .select("*")
    .single();

  if (updateError || !updated) {
    console.error("LEARNING CANDIDATE ROLLBACK ERROR", updateError?.code ?? "unknown");
    return { ok: false, status: 500, error: "Rollback konnte nicht gespeichert werden." };
  }

  if (candidate.insight_id) {
    const { error: insightError } = await admin
      .from("learning_insights")
      .update({ status: "rolled_back" })
      .eq("id", candidate.insight_id)
      .eq("user_id", userId);
    if (insightError) {
      console.error("LEARNING INSIGHT ROLLBACK ERROR", insightError.code ?? "unknown");
    }
  }

  await writeAuditEvent(admin, {
    userId,
    actor: "user",
    eventType: "learning.candidate_rolled_back",
    payload: {
      candidate_id: candidate.id,
      group: {
        task_class: candidate.task_class,
        complexity: candidate.complexity,
        intent: candidate.intent,
      },
      variant: candidate.variant,
      reason,
      note: "Rollback durch Nutzer; Baseline-Planung gilt wieder.",
    },
  });

  return {
    ok: true,
    candidate: updated as LearningCandidateRow,
    message: "Strategie zurückgerollt; zukünftige Missionen verwenden wieder die Baseline-Planung.",
  };
}

// ---------------------------------------------------------------------------
// Dashboard (nur reale Kennzahlen; synthetische Experimente getrennt)
// ---------------------------------------------------------------------------

export interface LearningDashboardData {
  generated_at: string;
  summary: {
    real_outcome_count: number;
    real_mission_count: number;
    success_count: number;
    failure_count: number;
    success_rate: number | null;
    success_rate_wilson_low: number | null;
    success_rate_wilson_high: number | null;
    min_sample_requirement: number;
    sufficient_for_recommendation: boolean;
    message: string | null;
    strategy_count: number;
    active_candidate_count: number;
    recommended_candidate_count: number;
    active_insight_count: number;
    contradiction_count: number;
    data_origin: "real";
  };
  synthetic: {
    experiment_count: number;
    latest_experiment_at: string | null;
    included_in_product_metrics: false;
    note: string;
  };
  strategies: ReturnType<typeof summarizeStrategies>;
  comparisons: StrategyComparison[];
  candidates: Array<LearningCandidateRow & { monitoring: RegressionCheck | null }>;
  insights: Array<LearningInsightRow & { expired: boolean }>;
  experiments: Array<{
    id: string;
    name: string;
    kind: string;
    status: string;
    task_class: string;
    complexity: string;
    intent: string;
    origin: string;
    evidence_level: string;
    baseline_variant: string;
    candidate_variant: string;
    case_count: number;
    baseline_score: number | null;
    candidate_score: number | null;
    comparison: Record<string, unknown>;
    created_at: string;
  }>;
  outcomes_recent: Array<{
    id: string;
    mission_id: string;
    revision: number;
    task_class: string;
    complexity: string;
    intent: string;
    strategy_key: string;
    strategy_variant: string;
    outcome_status: string;
    success: boolean;
    quality_score: number | null;
    cost_eur: number | null;
    duration_ms: number;
    retries: number;
    rework_count: number;
    user_correction_count: number;
    learning_candidate_id: string | null;
    dimensions: Record<string, { raw: number | null; score: number | null; measured: boolean; source: string }>;
    created_at: string;
  }>;
  migration_warnings: string[];
}

export async function loadLearningDashboard(input: {
  admin: SupabaseClient;
  userId: string;
}): Promise<LearningDashboardData> {
  const { admin, userId } = input;
  const warnings: string[] = [];

  const [outcomes, strategies, experiments, insights, candidates] = await Promise.all([
    safeRows<LearningOutcomeRow>(
      admin
        .from("learning_outcomes")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(2000),
      "learning_outcomes"
    ),
    safeRows<LearningStrategyRow>(
      admin
        .from("learning_strategies")
        .select("*")
        .eq("user_id", userId)
        .order("last_seen_at", { ascending: false })
        .limit(500),
      "learning_strategies"
    ),
    safeRows<LearningExperimentRow>(
      admin
        .from("learning_experiments")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(100),
      "learning_experiments"
    ),
    safeRows<LearningInsightRow>(
      admin
        .from("learning_insights")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(200),
      "learning_insights"
    ),
    safeRows<LearningCandidateRow>(
      admin
        .from("learning_candidates")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(200),
      "learning_candidates"
    ),
  ]);

  for (const label of [
    "learning_outcomes",
    "learning_strategies",
    "learning_experiments",
    "learning_insights",
    "learning_candidates",
  ]) {
    const exists =
      label === "learning_outcomes"
        ? outcomes.length > 0
        : label === "learning_strategies"
          ? strategies.length > 0
          : label === "learning_experiments"
            ? experiments.length > 0
            : label === "learning_insights"
              ? insights.length > 0
              : candidates.length > 0;
    // Fehlende Tabellen werden zusätzlich über eine leere Antwort nicht sicher erkannt;
    // der Status-Endpunkt prüft die Migrationen explizit.
    if (!exists) warnings.push(`${label}: keine Daten oder Tabelle nicht verfügbar`);
  }

  const latest = dedupeLatestOutcomes(outcomes);
  const labels: Record<string, string> = {};
  for (const row of strategies) labels[row.strategy_key] = row.label;

  const realCount = latest.length;
  const successes = latest.filter((row) => row.success).length;
  const failures = realCount - successes;
  const successRate = realCount > 0 ? round4(successes / realCount) : null;
  const wilson = realCount > 0 ? wilsonInterval(successes, realCount) : null;

  const strategyStats = summarizeStrategies(outcomes, labels);

  const groups = new Map<string, typeof strategyStats>();
  for (const stat of strategyStats) {
    const key = `${stat.task_class}|${stat.complexity}|${stat.intent}`;
    const list = groups.get(key) ?? [];
    list.push(stat);
    groups.set(key, list);
  }

  const comparisons: StrategyComparison[] = [];
  for (const stats of groups.values()) {
    if (stats.length < 2) continue;
    const sorted = [...stats].sort((a, b) => b.n - a.n);
    const baseline = sorted.find((item) => item.variant === "balanced") ?? sorted[0];
    for (const other of sorted) {
      if (other.strategy_key === baseline.strategy_key) continue;
      comparisons.push(computeStrategyComparison(baseline, other));
    }
  }

  const nowMs = Date.now();
  const candidatesWithMonitoring = candidates.map((candidate) => {
    let monitoring: RegressionCheck | null = null;
    if (candidate.status === "approved_active") {
      const groupLatest = latest.filter(
        (row) =>
          row.task_class === candidate.task_class &&
          row.complexity === candidate.complexity &&
          row.intent === candidate.intent
      );
      const post = groupLatest.filter(
        (row) => row.learning_candidate_id === candidate.id
      );
      const baselineRows = groupLatest.filter(
        (row) =>
          row.strategy_key === candidate.baseline_strategy_key &&
          row.learning_candidate_id !== candidate.id
      );
      const baselineRate =
        baselineRows.length >= LEARNING_MIN_BASELINE_SAMPLES
          ? baselineRows.filter((row) => row.success).length / baselineRows.length
          : null;
      monitoring = detectRegression({
        baselineSuccessRate: baselineRate,
        postOutcomes: post.map((row) => ({ success: row.success })),
      });
    }
    return { ...candidate, monitoring };
  });

  const activeInsights = insights.filter((row) => row.status === "active");
  const contradictionCount = insights.filter((row) => row.contradiction_flag).length;
  const recommendationReady =
    candidates.some((candidate) => candidate.status === "recommended") ||
    comparisons.some(
      (comparison) =>
        comparison.sufficient && comparison.verdict === "candidate_better"
    );

  const syntheticExperiments = experiments.filter(
    (experiment) => experiment.origin === "synthetic_benchmark"
  );

  const outcomesRecent = [...latest]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
    .slice(0, 25)
    .map((row) => {
      const dims = (row.dimensions_json ?? {}) as Record<string, unknown>;
      const dimensions: LearningDashboardData["outcomes_recent"][number]["dimensions"] = {};
      for (const [key, value] of Object.entries(dims)) {
        if (!value || typeof value !== "object") continue;
        const entry = value as Record<string, unknown>;
        dimensions[key] = {
          raw: toNumber(entry.raw),
          score: toNumber(entry.score),
          measured: entry.measured === true,
          source: typeof entry.source === "string" ? entry.source : "unknown",
        };
      }
      return {
        id: row.id,
        mission_id: row.mission_id,
        revision: row.revision,
        task_class: row.task_class,
        complexity: row.complexity,
        intent: row.intent,
        strategy_key: row.strategy_key,
        strategy_variant: row.strategy_variant,
        outcome_status: row.outcome_status,
        success: row.success,
        quality_score: toNumber(row.quality_score),
        cost_eur: toNumber(row.cost_eur),
        duration_ms: Number(row.duration_ms) || 0,
        retries: Number(row.retries) || 0,
        rework_count: Number(row.rework_count) || 0,
        user_correction_count: Number(row.user_correction_count) || 0,
        learning_candidate_id: row.learning_candidate_id,
        dimensions,
        created_at: row.created_at,
      };
    });

  return {
    generated_at: new Date().toISOString(),
    summary: {
      real_outcome_count: realCount,
      real_mission_count: new Set(latest.map((row) => row.mission_id)).size,
      success_count: successes,
      failure_count: failures,
      success_rate: successRate,
      success_rate_wilson_low: wilson ? round4(wilson.low) : null,
      success_rate_wilson_high: wilson ? round4(wilson.high) : null,
      min_sample_requirement: LEARNING_MIN_SAMPLES_RECOMMENDATION,
      sufficient_for_recommendation: recommendationReady,
      message: recommendationReady ? null : LEARNING_INSUFFICIENT_MESSAGE,
      strategy_count: strategyStats.length,
      active_candidate_count: candidates.filter((c) => c.status === "approved_active").length,
      recommended_candidate_count: candidates.filter((c) => c.status === "recommended").length,
      active_insight_count: activeInsights.length,
      contradiction_count: contradictionCount,
      data_origin: "real",
    },
    synthetic: {
      experiment_count: syntheticExperiments.length,
      latest_experiment_at: syntheticExperiments[0]?.created_at ?? null,
      included_in_product_metrics: false,
      note: "Synthetische Benchmark-Ergebnisse werden ausschließlich in Experimenten ausgewiesen und nicht in produktiven Kennzahlen verrechnet.",
    },
    strategies: strategyStats,
    comparisons,
    candidates: candidatesWithMonitoring,
    insights: insights.map((row) => ({
      ...row,
      expired: row.expires_at ? new Date(row.expires_at).getTime() < nowMs : false,
    })),
    experiments: experiments.map((experiment) => ({
      id: experiment.id,
      name: experiment.name,
      kind: experiment.kind,
      status: experiment.status,
      task_class: experiment.task_class,
      complexity: experiment.complexity,
      intent: experiment.intent,
      origin: experiment.origin,
      evidence_level: experiment.evidence_level,
      baseline_variant: experiment.baseline_variant,
      candidate_variant: experiment.candidate_variant,
      case_count: experiment.case_count,
      baseline_score: toNumber(experiment.baseline_score),
      candidate_score: toNumber(experiment.candidate_score),
      comparison: (experiment.comparison_json ?? {}) as Record<string, unknown>,
      created_at: experiment.created_at,
    })),
    outcomes_recent: outcomesRecent,
    migration_warnings: warnings,
  };
}

// Für die Experiment-API: synthetische Fälle transparent auflisten.
export function describeSyntheticCases(group: {
  task_class: string;
  complexity: LearningComplexity;
  intent: string;
}) {
  return buildBenchmarkCases({
    taskClass: group.task_class,
    complexity: group.complexity,
    intent: group.intent,
  });
}
