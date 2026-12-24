import {
  LEARNING_MIN_BENCHMARK_CASES,
  LEARNING_MIN_MONITOR_SAMPLES,
  LEARNING_MIN_SIMULATED_IMPROVEMENT,
  LEARNING_MONITOR_INSUFFICIENT_MESSAGE,
  LEARNING_REGRESSION_MARGIN,
  PLAN_VARIANTS,
  type LearningCandidateStatus,
  type PlanVariant,
  type StrategyComparison,
} from "./types.ts";
import { wilsonInterval } from "./stats.ts";

export interface CandidateDefinition {
  plan_variant: PlanVariant;
}

const ALLOWED_DEFINITION_KEYS = new Set(["plan_variant"]);
const FORBIDDEN_DEFINITION_KEYS = new Set([
  "cost_mode",
  "autonomy_level",
  "policies",
  "approval",
  "approvals",
  "max_cost_eur",
  "max_cost_eur_per_mission",
  "max_cost_step_eur",
  "allow_paid_fallback",
  "privacy",
  "require_eu_or_zero_retention",
]);

function isPlanVariant(value: unknown): value is PlanVariant {
  return typeof value === "string" && (PLAN_VARIANTS as readonly string[]).includes(value);
}

/**
 * Der Policy Controller darf ausschließlich den Planaufbau variieren.
 * Kostenmodus, Autonomiestufe, Policies, Freigaben und Datenschutz bleiben
 * unveränderlich – eine Learning-Engine-Änderung kann keine Regel lockern.
 */
export function sanitizeCandidateDefinition(
  input: unknown
):
  | { ok: true; definition: CandidateDefinition }
  | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Kandidatendefinition muss ein Objekt sein." };
  }
  const record = input as Record<string, unknown>;
  const keys = Object.keys(record);
  for (const key of keys) {
    if (FORBIDDEN_DEFINITION_KEYS.has(key)) {
      return {
        ok: false,
        error: `Die Learning Engine darf "${key}" nicht ändern; Sicherheits-, Kosten- und Freigaberegeln bleiben unveränderlich.`,
      };
    }
    if (!ALLOWED_DEFINITION_KEYS.has(key)) {
      return {
        ok: false,
        error: `Unzulässiger Parameter "${key}" für eine Kandidatenstrategie.`,
      };
    }
  }
  if (!isPlanVariant(record.plan_variant)) {
    return {
      ok: false,
      error: `plan_variant muss einem der Werte ${PLAN_VARIANTS.join(", ")} entsprechen.`,
    };
  }
  return { ok: true, definition: { plan_variant: record.plan_variant } };
}

export function validateCandidateSafetyInvariants(input: {
  definition: unknown;
  effectiveCostMode: string;
  candidateCostMode?: unknown;
}): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const sanitized = sanitizeCandidateDefinition(input.definition);
  if (!sanitized.ok) {
    reasons.push(sanitized.error);
  }
  if (
    input.candidateCostMode !== undefined &&
    input.candidateCostMode !== input.effectiveCostMode
  ) {
    reasons.push("Kostenmodus darf durch eine Kandidatenstrategie nicht verändert werden.");
  }
  return { ok: reasons.length === 0, reasons };
}

export interface ExperimentEvidenceInput {
  status: string;
  case_count: number;
  baseline_score: number | string | null;
  candidate_score: number | string | null;
  evidence_level: string;
}

export interface SimulatedAdoptionDecision {
  eligible: boolean;
  decision: "recommended" | "rejected";
  evidence_level: "simulated";
  improvement: number | null;
  reasons: string[];
}

export function evaluateSimulatedAdoption(
  input: ExperimentEvidenceInput
): SimulatedAdoptionDecision {
  const reasons: string[] = [];
  const baseline = Number(input.baseline_score);
  const candidate = Number(input.candidate_score);
  const improvement =
    Number.isFinite(baseline) && Number.isFinite(candidate)
      ? Math.round((candidate - baseline) * 10000) / 10000
      : null;

  if (input.status !== "completed") {
    reasons.push(`Experimentstatus ist "${input.status}".`);
  }
  if (input.case_count < LEARNING_MIN_BENCHMARK_CASES) {
    reasons.push(
      `Nur ${input.case_count} von mindestens ${LEARNING_MIN_BENCHMARK_CASES} synthetischen Testfällen.`
    );
  }
  if (improvement === null) {
    reasons.push("Scores sind nicht verfügbar.");
  } else {
    if (improvement <= 0) {
      reasons.push("Kandidat verbessert den Baseline-Score nicht.");
    } else if (improvement < LEARNING_MIN_SIMULATED_IMPROVEMENT) {
      reasons.push(
        `Verbesserung ${improvement.toFixed(3)} unter Mindestwert ${LEARNING_MIN_SIMULATED_IMPROVEMENT}.`
      );
    }
  }
  if (input.evidence_level !== "simulated") {
    reasons.push("Unerwartetes Evidenzniveau für ein synthetisches Benchmark-Experiment.");
  }

  const eligible = reasons.length === 0;
  return {
    eligible,
    decision: eligible ? "recommended" : "rejected",
    evidence_level: "simulated",
    improvement,
    reasons: eligible
      ? [
          `Simulierter Benchmark über ${input.case_count} Testfälle: Verbesserung +${(improvement ?? 0).toFixed(3)}.`,
          "Sicherheits-, Kosten- und Freigaberegeln bleiben unverändert; Aktivierung nur nach ausdrücklicher Nutzerfreigabe.",
        ]
      : reasons,
  };
}

export interface MeasuredAdoptionDecision {
  eligible: boolean;
  decision: "recommended" | "rejected";
  evidence_level: "measured";
  reasons: string[];
}

export function evaluateMeasuredAdoption(
  comparison: StrategyComparison
): MeasuredAdoptionDecision {
  const reasons: string[] = [...comparison.reasons];
  const eligible = comparison.sufficient && comparison.verdict === "candidate_better";
  if (!comparison.sufficient) {
    reasons.unshift(comparison.message);
  } else if (!eligible) {
    reasons.unshift(comparison.message);
  }
  return {
    eligible,
    decision: eligible ? "recommended" : "rejected",
    evidence_level: "measured",
    reasons,
  };
}

export function candidateStatusAfterDecision(
  eligible: boolean,
  alreadyActive: boolean
): LearningCandidateStatus {
  if (!eligible) return "rejected";
  return alreadyActive ? "approved_active" : "recommended";
}

export interface RegressionCheck {
  status: "insufficient_data" | "stable" | "regression";
  n: number;
  successes: number;
  success_rate: number | null;
  wilson_low: number | null;
  wilson_high: number | null;
  baseline_success_rate: number | null;
  threshold: number | null;
  message: string;
}

/**
 * Regressionserkennung nach Aktivierung einer Strategie:
 * Rollback nur wenn mindestens 5 neue reale Outcomes vorliegen UND die obere
 * Grenze des 95-%-Konfidenzintervalls der Erfolgsquote unter der
 * Baseline-Erfolgsquote (abzüglich Sicherheitsabstand) liegt.
 */
export function detectRegression(input: {
  baselineSuccessRate: number | null;
  postOutcomes: Array<{ success: boolean }>;
  minSamples?: number;
  margin?: number;
}): RegressionCheck {
  const minSamples = input.minSamples ?? LEARNING_MIN_MONITOR_SAMPLES;
  const margin = input.margin ?? LEARNING_REGRESSION_MARGIN;
  const n = input.postOutcomes.length;
  const successes = input.postOutcomes.filter((item) => item.success).length;
  const successRate = n > 0 ? Math.round((successes / n) * 10000) / 10000 : null;
  const wilson = wilsonInterval(successes, n);
  const baseline = input.baselineSuccessRate;

  if (n < minSamples || baseline === null || !Number.isFinite(baseline) || wilson === null) {
    return {
      status: "insufficient_data",
      n,
      successes,
      success_rate: successRate,
      wilson_low: wilson ? Math.round(wilson.low * 10000) / 10000 : null,
      wilson_high: wilson ? Math.round(wilson.high * 10000) / 10000 : null,
      baseline_success_rate: baseline,
      threshold: baseline !== null ? Math.round((baseline - margin) * 10000) / 10000 : null,
      message:
        n < minSamples
          ? `${LEARNING_MONITOR_INSUFFICIENT_MESSAGE} (${n}/${minSamples} neue Outcomes)`
          : LEARNING_MONITOR_INSUFFICIENT_MESSAGE,
    };
  }

  const threshold = Math.round((baseline - margin) * 10000) / 10000;
  const wilsonHigh = Math.round(wilson.high * 10000) / 10000;
  const wilsonLow = Math.round(wilson.low * 10000) / 10000;
  const isRegression = wilsonHigh < threshold;

  return {
    status: isRegression ? "regression" : "stable",
    n,
    successes,
    success_rate: successRate,
    wilson_low: wilsonLow,
    wilson_high: wilsonHigh,
    baseline_success_rate: baseline,
    threshold,
    message: isRegression
      ? `Regression erkannt: obere 95-%-KI-Grenze ${wilsonHigh.toFixed(3)} liegt unter Schwelle ${threshold.toFixed(3)} (Baseline ${baseline.toFixed(3)}).`
      : `Keine Regression: obere 95-%-KI-Grenze ${wilsonHigh.toFixed(3)} liegt nicht unter Schwelle ${threshold.toFixed(3)}.`,
  };
}
