import type {
  LedgerVariant,
  LearningComparisonGroup,
  LearningOutcomeRow,
  StrategyComparison,
  StrategyStats,
} from "./types.ts";
import {
  LEARNING_CONFIDENCE_Z_95,
  LEARNING_DIMENSION_KEYS,
  LEARNING_INSUFFICIENT_MESSAGE,
  LEARNING_MIN_BASELINE_SAMPLES,
  LEARNING_MIN_CI_MARGIN,
  LEARNING_MIN_IMPROVEMENT,
  LEARNING_MIN_SAMPLES_RECOMMENDATION,
} from "./types.ts";

export interface WilsonInterval {
  low: number;
  high: number;
}

export function wilsonInterval(
  successes: number,
  n: number,
  z: number = LEARNING_CONFIDENCE_Z_95
): WilsonInterval | null {
  if (!Number.isFinite(successes) || !Number.isFinite(n) || n <= 0) return null;
  const safeSuccesses = Math.min(Math.max(successes, 0), n);
  const p = safeSuccesses / n;
  const z2 = z * z;
  const denominator = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denominator;
  const halfWidth =
    (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denominator;
  return {
    low: Math.max(0, Math.min(1, center - halfWidth)),
    high: Math.max(0, Math.min(1, center + halfWidth)),
  };
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Historische Revisionen bleiben im Ledger erhalten; für Auswertungen zählt
 * je Mission die höchste Revision (keine stillschweigende Überschreibung).
 */
export function dedupeLatestOutcomes(rows: LearningOutcomeRow[]): LearningOutcomeRow[] {
  const latest = new Map<string, LearningOutcomeRow>();
  for (const row of rows) {
    const existing = latest.get(row.mission_id);
    if (!existing || row.revision > existing.revision) {
      latest.set(row.mission_id, row);
    }
  }
  return Array.from(latest.values()).sort((a, b) =>
    a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0
  );
}

export function comparisonGroupKey(group: LearningComparisonGroup): string {
  return `${group.task_class}|${group.complexity}|${group.intent}`;
}

function isDimensionsComplete(dimensions: unknown): boolean {
  if (!dimensions || typeof dimensions !== "object") return false;
  const record = dimensions as Record<string, unknown>;
  return LEARNING_DIMENSION_KEYS.every((key) => {
    const entry = record[key];
    return Boolean(entry) && typeof entry === "object";
  });
}

function dimensionMeasured(row: LearningOutcomeRow, key: string): boolean {
  const record = row.dimensions_json as Record<string, unknown> | null;
  const entry = record?.[key];
  if (!entry || typeof entry !== "object") return false;
  return (entry as { measured?: unknown }).measured === true;
}

function computeDataQuality(rows: LearningOutcomeRow[]): StrategyStats["data_quality"] {
  if (rows.length === 0) {
    return {
      score: 0,
      level: "low",
      missing_fields: ["outcomes"],
    };
  }
  const missing = new Set<string>();
  let missingCount = 0;
  const totalChecks = rows.length * 5;
  for (const row of rows) {
    if (!Number.isFinite(row.step_count) || row.step_count <= 0) {
      missing.add("steps");
      missingCount += 1;
    }
    if (!dimensionMeasured(row, "cost_eur")) {
      missing.add("cost");
      missingCount += 1;
    }
    if (!dimensionMeasured(row, "latency_ms")) {
      missing.add("latency");
      missingCount += 1;
    }
    if (!isDimensionsComplete(row.dimensions_json)) {
      missing.add("dimensions");
      missingCount += 1;
    }
    const models = Array.isArray(row.models_json) ? row.models_json : [];
    const tools = Array.isArray(row.tools_json) ? row.tools_json : [];
    if (models.length === 0 && tools.length === 0) {
      missing.add("provenance");
      missingCount += 1;
    }
  }
  const score = round4(Math.max(0, 1 - missingCount / totalChecks));
  return {
    score,
    level: score >= 0.85 ? "high" : score >= 0.6 ? "medium" : "low",
    missing_fields: Array.from(missing).sort(),
  };
}

export function summarizeStrategy(
  rows: LearningOutcomeRow[],
  labels: Record<string, string> = {}
): StrategyStats {
  const first = rows[0];
  const n = rows.length;
  const successes = rows.filter((row) => row.success).length;
  const failures = n - successes;
  const successRate = n > 0 ? successes / n : null;
  const wilson =
    successRate !== null ? wilsonInterval(successes, n) : null;

  const qualities = rows
    .map((row) => toNumber(row.quality_score))
    .filter((value): value is number => value !== null);
  const avgQuality =
    qualities.length > 0
      ? round4(qualities.reduce((sum, value) => sum + value, 0) / qualities.length)
      : null;
  let qualityStddev: number | null = null;
  if (qualities.length > 1 && avgQuality !== null) {
    const variance =
      qualities.reduce((sum, value) => sum + (value - avgQuality) ** 2, 0) /
      (qualities.length - 1);
    qualityStddev = round4(Math.sqrt(variance));
  }

  const costs = rows
    .filter((row) => dimensionMeasured(row, "cost_eur"))
    .map((row) => toNumber(row.cost_eur))
    .filter((value): value is number => value !== null);
  const latencies = rows
    .map((row) => {
      const record = row.dimensions_json as Record<string, unknown> | null;
      const entry = record?.latency_ms as { raw?: unknown } | undefined;
      return typeof entry?.raw === "number" ? entry.raw : null;
    })
    .filter((value): value is number => value !== null);
  const durations = rows.map((row) => row.duration_ms).filter((v) => Number.isFinite(v));
  const retries = rows.map((row) => row.retries).filter((v) => Number.isFinite(v));
  const reworks = rows.map((row) => row.rework_count).filter((v) => Number.isFinite(v));

  const average = (values: number[]): number | null =>
    values.length > 0
      ? round4(values.reduce((sum, value) => sum + value, 0) / values.length)
      : null;

  const sufficient = n >= LEARNING_MIN_SAMPLES_RECOMMENDATION;

  return {
    strategy_key: first.strategy_key,
    structure_key: first.structure_key,
    label: labels[first.strategy_key] ?? `${first.strategy_variant} · ${first.strategy_key.slice(0, 18)}`,
    variant: first.strategy_variant,
    task_class: first.task_class,
    complexity: first.complexity,
    intent: first.intent,
    n,
    successes,
    failures,
    success_rate: successRate === null ? null : round4(successRate),
    success_rate_wilson_low: wilson ? round4(wilson.low) : null,
    success_rate_wilson_high: wilson ? round4(wilson.high) : null,
    avg_quality: avgQuality,
    quality_stddev: qualityStddev,
    avg_cost_eur: average(costs),
    avg_latency_ms: average(latencies),
    avg_duration_ms: average(durations),
    avg_retries: average(retries),
    avg_rework: average(reworks),
    data_quality: computeDataQuality(rows),
    sufficient,
    sample_requirement: LEARNING_MIN_SAMPLES_RECOMMENDATION,
    message: sufficient ? null : LEARNING_INSUFFICIENT_MESSAGE,
  };
}

export function summarizeStrategies(
  outcomes: LearningOutcomeRow[],
  labels: Record<string, string> = {}
): StrategyStats[] {
  const latest = dedupeLatestOutcomes(outcomes);
  const groups = new Map<string, LearningOutcomeRow[]>();
  for (const row of latest) {
    const key = `${row.task_class}|${row.complexity}|${row.intent}|${row.strategy_key}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  return Array.from(groups.values())
    .map((rows) => summarizeStrategy(rows, labels))
    .sort((a, b) => {
      if (a.task_class !== b.task_class) return a.task_class < b.task_class ? -1 : 1;
      if (a.complexity !== b.complexity) return a.complexity < b.complexity ? -1 : 1;
      if (a.intent !== b.intent) return a.intent < b.intent ? -1 : 1;
      return b.n - a.n;
    });
}

function delta(a: number | null, b: number | null): number | null {
  if (a === null || b === null) return null;
  return round4(a - b);
}

export function computeStrategyComparison(
  baseline: StrategyStats,
  candidate: StrategyStats
): StrategyComparison {
  const group: LearningComparisonGroup = {
    task_class: baseline.task_class,
    complexity: baseline.complexity,
    intent: baseline.intent,
  };

  const deltas = {
    success_rate: delta(candidate.success_rate, baseline.success_rate),
    avg_quality: delta(candidate.avg_quality, baseline.avg_quality),
    avg_cost_eur: delta(candidate.avg_cost_eur, baseline.avg_cost_eur),
    avg_latency_ms: delta(candidate.avg_latency_ms, baseline.avg_latency_ms),
    avg_duration_ms: delta(candidate.avg_duration_ms, baseline.avg_duration_ms),
  };

  const criteria = {
    min_candidate_samples: LEARNING_MIN_SAMPLES_RECOMMENDATION,
    min_baseline_samples: LEARNING_MIN_BASELINE_SAMPLES,
    min_success_rate_improvement: LEARNING_MIN_IMPROVEMENT,
    min_ci_margin: LEARNING_MIN_CI_MARGIN,
    confidence_level: 0.95 as const,
    candidate_wilson_low: candidate.success_rate_wilson_low,
    baseline_wilson_high: baseline.success_rate_wilson_high,
  };

  const base: Omit<StrategyComparison, "sufficient" | "verdict" | "message" | "reasons"> = {
    comparison_group: group,
    baseline,
    candidate,
    deltas,
    criteria,
    evidence_level: "measured",
    data_origin: "real",
  };

  if (
    baseline.task_class !== candidate.task_class ||
    baseline.complexity !== candidate.complexity ||
    baseline.intent !== candidate.intent
  ) {
    return {
      ...base,
      sufficient: false,
      verdict: "inconclusive",
      message:
        "Die Strategien gehören zu unterschiedlichen Aufgabenklassen, Komplexitäten oder Intents und werden nicht direkt verglichen.",
      reasons: ["Vergleichsgruppe stimmt nicht überein."],
    };
  }

  const reasons: string[] = [];
  if (candidate.n < LEARNING_MIN_SAMPLES_RECOMMENDATION) {
    reasons.push(
      `Kandidat hat ${candidate.n} von mindestens ${LEARNING_MIN_SAMPLES_RECOMMENDATION} ausgewerteten Missionen.`
    );
  }
  if (baseline.n < LEARNING_MIN_BASELINE_SAMPLES) {
    reasons.push(
      `Baseline hat ${baseline.n} von mindestens ${LEARNING_MIN_BASELINE_SAMPLES} ausgewerteten Missionen.`
    );
  }
  if (reasons.length > 0) {
    return {
      ...base,
      sufficient: false,
      verdict: "insufficient_data",
      message: LEARNING_INSUFFICIENT_MESSAGE,
      reasons,
    };
  }

  const candLow = candidate.success_rate_wilson_low;
  const candHigh = candidate.success_rate_wilson_high;
  const baseLow = baseline.success_rate_wilson_low;
  const baseHigh = baseline.success_rate_wilson_high;
  const candRate = candidate.success_rate;
  const baseRate = baseline.success_rate;

  if (
    candLow === null ||
    candHigh === null ||
    baseLow === null ||
    baseHigh === null ||
    candRate === null ||
    baseRate === null
  ) {
    return {
      ...base,
      sufficient: false,
      verdict: "insufficient_data",
      message: LEARNING_INSUFFICIENT_MESSAGE,
      reasons: ["Erfolgsquote oder Konfidenzintervall nicht verfügbar."],
    };
  }

  const candidateClearlyBetter =
    candLow >= baseHigh + LEARNING_MIN_CI_MARGIN &&
    candRate - baseRate >= LEARNING_MIN_IMPROVEMENT;
  const baselineClearlyBetter =
    baseLow >= candHigh + LEARNING_MIN_CI_MARGIN &&
    baseRate - candRate >= LEARNING_MIN_IMPROVEMENT;

  if (candidateClearlyBetter) {
    return {
      ...base,
      sufficient: true,
      verdict: "candidate_better",
      message: `Gemessene Verbesserung: Erfolgsquote ${(candRate * 100).toFixed(1)} % gegenüber ${(baseRate * 100).toFixed(1)} % (95-%-Konfidenzintervalle getrennt, Mindestvorsprung ${(LEARNING_MIN_CI_MARGIN * 100).toFixed(0)} Prozentpunkte).`,
      reasons: [
        `Kandidat: n=${candidate.n}, Erfolgsquote ${(candRate * 100).toFixed(1)} %, 95-%-KI [${(candLow * 100).toFixed(1)} %, ${(candHigh * 100).toFixed(1)} %].`,
        `Baseline: n=${baseline.n}, Erfolgsquote ${(baseRate * 100).toFixed(1)} %, 95-%-KI [${(baseLow * 100).toFixed(1)} %, ${(baseHigh * 100).toFixed(1)} %].`,
      ],
    };
  }

  if (baselineClearlyBetter) {
    return {
      ...base,
      sufficient: true,
      verdict: "baseline_better",
      message: `Die Baseline ist messbar besser: Erfolgsquote ${(baseRate * 100).toFixed(1)} % gegenüber ${(candRate * 100).toFixed(1)} %.`,
      reasons: [
        `Baseline: n=${baseline.n}, 95-%-KI [${(baseLow * 100).toFixed(1)} %, ${(baseHigh * 100).toFixed(1)} %].`,
        `Kandidat: n=${candidate.n}, 95-%-KI [${(candLow * 100).toFixed(1)} %, ${(candHigh * 100).toFixed(1)} %].`,
      ],
    };
  }

  return {
    ...base,
    sufficient: true,
    verdict: "inconclusive",
    message:
      "Kein statistisch belastbarer Unterschied: Die 95-%-Konfidenzintervalle überlappen oder der Mindestvorsprung wird nicht erreicht.",
    reasons: [
      `Kandidat: n=${candidate.n}, 95-%-KI [${(candLow * 100).toFixed(1)} %, ${(candHigh * 100).toFixed(1)} %].`,
      `Baseline: n=${baseline.n}, 95-%-KI [${(baseLow * 100).toFixed(1)} %, ${(baseHigh * 100).toFixed(1)} %].`,
    ],
  };
}

export function findStrategyStats(
  outcomes: LearningOutcomeRow[],
  group: LearningComparisonGroup,
  strategyKey: string,
  labels: Record<string, string> = {}
): StrategyStats | null {
  const latest = dedupeLatestOutcomes(outcomes).filter(
    (row) =>
      row.task_class === group.task_class &&
      row.complexity === group.complexity &&
      row.intent === group.intent &&
      row.strategy_key === strategyKey
  );
  if (latest.length === 0) return null;
  return summarizeStrategy(latest, labels);
}

export function emptyStrategyStats(input: {
  strategy_key: string;
  structure_key?: string;
  label?: string;
  variant: LedgerVariant;
  task_class: string;
  complexity: "low" | "medium" | "high";
  intent: string;
}): StrategyStats {
  return {
    strategy_key: input.strategy_key,
    structure_key: input.structure_key ?? "",
    label: input.label ?? `${input.variant} · ${input.strategy_key.slice(0, 18)}`,
    variant: input.variant,
    task_class: input.task_class,
    complexity: input.complexity,
    intent: input.intent,
    n: 0,
    successes: 0,
    failures: 0,
    success_rate: null,
    success_rate_wilson_low: null,
    success_rate_wilson_high: null,
    avg_quality: null,
    quality_stddev: null,
    avg_cost_eur: null,
    avg_latency_ms: null,
    avg_duration_ms: null,
    avg_retries: null,
    avg_rework: null,
    data_quality: { score: 0, level: "low", missing_fields: ["outcomes"] },
    sufficient: false,
    sample_requirement: LEARNING_MIN_SAMPLES_RECOMMENDATION,
    message: LEARNING_INSUFFICIENT_MESSAGE,
  };
}
