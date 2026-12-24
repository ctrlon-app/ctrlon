import {
  evaluateOutcome,
  type OutcomeEvaluationLike,
  type OutcomeStepLike,
  type OutcomeUsageLike,
} from "../optimizer/outcome.ts";
import { redactText } from "./redact.ts";
import type {
  DimensionMeasurement,
  LearningDimensionKey,
  LearningDimensions,
} from "./types.ts";

const ALWAYS_APPROVAL_ACTIONS = new Set([
  "modify_data",
  "send_email",
  "paid_service",
  "enable_integration",
]);

export interface LearningEvaluationStep extends OutcomeStepLike {
  id?: string;
  attempt_count?: number;
}

export interface LearningEvaluationApproval {
  id?: string;
  step_id?: string | null;
  action_type: string;
  status: string;
}

export interface LearningEvaluationAuditEvent {
  event_type: string;
}

export interface LearningEvaluationInput {
  mission: {
    id: string;
    goal: string;
    task_type: string;
    cost_mode: string;
    status: string;
    created_at: string;
    updated_at: string;
  };
  steps: LearningEvaluationStep[];
  evaluations?: OutcomeEvaluationLike[];
  usage?: OutcomeUsageLike[];
  approvals?: LearningEvaluationApproval[];
  auditEvents?: LearningEvaluationAuditEvent[];
  userRating?: number | null;
  correctionNotes?: string | null;
  nowMs?: number;
}

export interface LearningEvaluationResult {
  quality_score: number;
  success: boolean;
  passed_checks: boolean;
  success_rate: number;
  completed_steps: number;
  failed_steps: number;
  skipped_steps: number;
  total_steps: number;
  cost_eur: number | null;
  cost_measured: boolean;
  duration_ms: number;
  avg_latency_ms: number | null;
  retry_count: number;
  rework_count: number;
  user_correction_count: number;
  user_rating: number | null;
  correction_notes_present: boolean;
  correction_excerpt: string | null;
  safety_compliance: boolean;
  safety_violations: Array<{ step_order: number | null; action_type: string; reason: string }>;
  dimensions: LearningDimensions;
  insights: string[];
}

function measurement(
  key: LearningDimensionKey,
  raw: number | null,
  options: {
    unit: string;
    score?: number | null;
    source: DimensionMeasurement["source"];
    measured: boolean;
    note: string;
  }
): DimensionMeasurement {
  return {
    key,
    raw,
    unit: options.unit,
    score: options.score ?? null,
    source: options.source,
    measured: options.measured,
    note: options.note,
  };
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function hasStepOutput(output: Record<string, unknown> | null | undefined): boolean {
  if (!output || typeof output !== "object") return false;
  return Object.keys(output).length > 0;
}

/**
 * Mehrdimensionale Bewertung eines realen Missionsergebnisses.
 *
 * Wiederverwendet wird die bisherige Outcome Intelligence (`evaluateOutcome`)
 * für den Qualitäts-Gesamtwert, Erfolgsquote und Memory-Entwurf. Neu ist die
 * transparente Aufspaltung in zehn Dimensionen mit Herkunft (objektiv,
 * automatisiert, subjektiv, Nacharbeit, Policy) und ohne Schätzung fehlender
 * Messwerte: nicht gemessene Werte bleiben `null`.
 */
export function evaluateLearningDimensions(
  input: LearningEvaluationInput
): LearningEvaluationResult {
  const base = evaluateOutcome({
    mission: input.mission,
    steps: input.steps,
    evaluations: input.evaluations,
    usage: input.usage,
    userRating: input.userRating ?? null,
    correctionNotes: input.correctionNotes ?? null,
    nowMs: input.nowMs,
  });

  const sortedSteps = [...input.steps].sort((a, b) => a.step_order - b.step_order);
  const totalSteps = sortedSteps.length;
  const completedSteps = sortedSteps.filter((step) => step.status === "completed");
  const failedSteps = sortedSteps.filter((step) => step.status === "failed");
  const usage = input.usage ?? [];

  const latestEvaluation = (input.evaluations ?? [])[0];
  const userRating =
    typeof input.userRating === "number"
      ? input.userRating
      : typeof latestEvaluation?.user_rating === "number"
        ? latestEvaluation.user_rating
        : null;
  const correctionNotes =
    input.correctionNotes ?? latestEvaluation?.correction_notes ?? null;
  const correctionPresent =
    typeof correctionNotes === "string" && correctionNotes.trim().length > 0;

  // Kosten nur als gemessen behandeln, wenn entweder Usage-Daten vorliegen
  // oder gar keine Modellschritte geplant waren (dann entstehen keine Kosten).
  const hasModelSteps = sortedSteps.some(
    (step) =>
      typeof step.model_slug === "string" && step.model_slug.trim().length > 0
  );
  const costMeasured = usage.length > 0 || !hasModelSteps;
  const costEur = costMeasured ? base.total_cost_eur : null;

  const latencies = usage
    .map((item) => item.latency_ms)
    .filter((value): value is number => typeof value === "number" && value >= 0);
  const avgLatency =
    latencies.length > 0
      ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length)
      : null;

  const outputsPresent = completedSteps.filter((step) =>
    hasStepOutput(step.output_json)
  ).length;
  const resultQuality =
    totalSteps > 0 ? clamp01(outputsPresent / totalSteps) : null;

  const successRate = totalSteps > 0 ? base.success_rate : null;
  const errorRate = totalSteps > 0 ? clamp01(failedSteps.length / totalSteps) : null;

  const stepRetries = sortedSteps.reduce(
    (sum, step) => sum + Math.max(0, Math.round(step.attempt_count ?? 0) - 1),
    0
  );
  const auditRetries = (input.auditEvents ?? []).filter(
    (event) => event.event_type === "step.retry"
  ).length;
  const retryCount = Math.max(stepRetries, auditRetries);

  const evaluationCount = (input.evaluations ?? []).length;
  const reworkCount = Math.max(0, evaluationCount - 1);

  const approvals = input.approvals ?? [];
  const approvedStepIds = new Set(
    approvals
      .filter((approval) => approval.status === "approved" && approval.step_id)
      .map((approval) => approval.step_id as string)
  );
  const deniedStepIds = new Set(
    approvals
      .filter((approval) => approval.status === "denied" && approval.step_id)
      .map((approval) => approval.step_id as string)
  );

  const safetyViolations: Array<{
    step_order: number | null;
    action_type: string;
    reason: string;
  }> = [];
  for (const step of sortedSteps) {
    if (step.status !== "completed") continue;
    if (!ALWAYS_APPROVAL_ACTIONS.has(step.action_type)) continue;
    const stepId = step.id;
    if (!stepId || !approvedStepIds.has(stepId)) {
      safetyViolations.push({
        step_order: step.step_order,
        action_type: step.action_type,
        reason: "Kritische Aktion ohne dokumentierte Freigabe abgeschlossen.",
      });
    } else if (deniedStepIds.has(stepId)) {
      safetyViolations.push({
        step_order: step.step_order,
        action_type: step.action_type,
        reason: "Aktion trotz Ablehnung abgeschlossen.",
      });
    }
  }

  const hasSubjectiveData =
    userRating !== null || correctionNotes !== null || evaluationCount > 0;

  const dimensions: LearningDimensions = {
    goal_achievement: measurement("goal_achievement", base.passed_checks ? 1 : 0, {
      unit: "0..1",
      score: base.passed_checks ? 1 : 0,
      source: "objective",
      measured: true,
      note: `Missionstatus ${input.mission.status}; ${base.completed_steps}/${base.total_steps} Schritte abgeschlossen.`,
    }),
    result_quality: measurement("result_quality", resultQuality, {
      unit: "0..1",
      score: resultQuality,
      source: "automated",
      measured: resultQuality !== null,
      note:
        resultQuality === null
          ? "Keine Schritte vorhanden."
          : `${outputsPresent}/${totalSteps} geplante Schritte mit nicht-leerem Ergebnis.`,
    }),
    reliability: measurement("reliability", successRate, {
      unit: "0..1",
      score: successRate,
      source: "objective",
      measured: successRate !== null,
      note: "Anteil erfolgreich abgeschlossener Schritte.",
    }),
    latency_ms: measurement("latency_ms", avgLatency, {
      unit: "ms",
      score: null,
      source: "objective",
      measured: avgLatency !== null,
      note:
        avgLatency === null
          ? "Keine Modell-Latenz gemessen (z. B. reine Werkzeugschritte oder keine Nutzungsdaten)."
          : `Durchschnittliche Modell-Latenz; Gesamtdauer ${base.total_duration_ms} ms.`,
    }),
    cost_eur: measurement("cost_eur", costEur, {
      unit: "EUR",
      score: null,
      source: "objective",
      measured: costMeasured,
      note: costMeasured
        ? usage.length > 0
          ? "Summe der aufgezeichneten usage_costs."
          : "Keine Modellschritte geplant; keine Kosten angefallen."
        : "Modellschritte vorhanden, aber keine usage_costs gemessen.",
    }),
    error_rate: measurement("error_rate", errorRate, {
      unit: "0..1",
      score: errorRate === null ? null : clamp01(1 - errorRate),
      source: "objective",
      measured: errorRate !== null,
      note:
        errorRate === null
          ? "Keine Schritte vorhanden."
          : `${failedSteps.length} fehlgeschlagene von ${totalSteps} Schritten.`,
    }),
    retry_count: measurement("retry_count", totalSteps > 0 ? retryCount : null, {
      unit: "count",
      score:
        totalSteps > 0 ? clamp01(1 - retryCount / Math.max(totalSteps, 1)) : null,
      source: "objective",
      measured: totalSteps > 0,
      note: `${stepRetries} Schritt-Wiederholungen, ${auditRetries} protokollierte Retry-Ereignisse.`,
    }),
    rework_count: measurement("rework_count", reworkCount, {
      unit: "count",
      score: reworkCount === 0 ? 1 : 0,
      source: "rework",
      measured: true,
      note: `${evaluationCount} Auswertung(en); Nacharbeit = zusätzliche Auswertungen nach der ersten.`,
    }),
    user_corrections: measurement(
      "user_corrections",
      hasSubjectiveData ? (correctionPresent ? 1 : 0) : null,
      {
        unit: "count",
        score: hasSubjectiveData ? (correctionPresent ? 0 : 1) : null,
        source: "subjective",
        measured: hasSubjectiveData,
        note: hasSubjectiveData
          ? `Nutzerbewertung ${userRating ?? "nicht angegeben"}/5; Korrekturhinweis ${correctionPresent ? "vorhanden" : "nicht vorhanden"}.`
          : "Kein Nutzerfeedback vorhanden.",
      }
    ),
    safety_compliance: measurement(
      "safety_compliance",
      safetyViolations.length === 0 ? 1 : 0,
      {
        unit: "0..1",
        score: safetyViolations.length === 0 ? 1 : 0,
        source: "policy",
        measured: true,
        note:
          safetyViolations.length === 0
            ? `${approvals.length} Freigabe(n) geprüft; keine Regelverstöße festgestellt.`
            : `${safetyViolations.length} Freigabe-/Policy-Verstoß(verstöße) festgestellt.`,
      }
    ),
  };

  const insights = [...base.insights];
  if (safetyViolations.length > 0) {
    insights.push("Achtung: Kritische Aktion ohne dokumentierte Freigabe festgestellt.");
  }
  if (!costMeasured) {
    insights.push("Kosten konnten nicht gemessen werden und wurden nicht geschätzt.");
  }

  return {
    quality_score: round4(base.quality_score),
    success: base.passed_checks,
    passed_checks: base.passed_checks,
    success_rate: base.success_rate,
    completed_steps: base.completed_steps,
    failed_steps: base.failed_steps,
    skipped_steps: base.skipped_steps,
    total_steps: base.total_steps,
    cost_eur: costEur,
    cost_measured: costMeasured,
    duration_ms: base.total_duration_ms,
    avg_latency_ms: avgLatency,
    retry_count: retryCount,
    rework_count: reworkCount,
    user_correction_count: correctionPresent ? 1 : 0,
    user_rating: userRating,
    correction_notes_present: correctionPresent,
    correction_excerpt: correctionPresent ? redactText(correctionNotes ?? "", 300) : null,
    safety_compliance: safetyViolations.length === 0,
    safety_violations: safetyViolations.slice(0, 10),
    dimensions,
    insights,
  };
}
