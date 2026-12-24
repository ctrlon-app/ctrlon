export const PLAN_VARIANTS = ["fast", "balanced", "thorough", "parallel"] as const;
export type PlanVariant = (typeof PLAN_VARIANTS)[number];

export const LEDGER_VARIANTS = [...PLAN_VARIANTS, "custom"] as const;
export type LedgerVariant = (typeof LEDGER_VARIANTS)[number];

export const LEARNING_DIMENSION_KEYS = [
  "goal_achievement",
  "result_quality",
  "reliability",
  "latency_ms",
  "cost_eur",
  "error_rate",
  "retry_count",
  "rework_count",
  "user_corrections",
  "safety_compliance",
] as const;

export type LearningDimensionKey = (typeof LEARNING_DIMENSION_KEYS)[number];

export type DimensionSource =
  | "objective"
  | "automated"
  | "subjective"
  | "rework"
  | "policy";

export interface DimensionMeasurement {
  key: LearningDimensionKey;
  raw: number | null;
  unit: string;
  score: number | null;
  source: DimensionSource;
  measured: boolean;
  note: string;
}

export type LearningDimensions = Record<LearningDimensionKey, DimensionMeasurement>;

export const LEARNING_INSIGHT_KINDS = [
  "observed_fact",
  "statistical_finding",
  "hypothesis",
  "user_preference",
  "validated_recommendation",
] as const;
export type LearningInsightKind = (typeof LEARNING_INSIGHT_KINDS)[number];

export const LEARNING_INSIGHT_STATUSES = [
  "active",
  "superseded",
  "retracted",
  "rolled_back",
] as const;
export type LearningInsightStatus = (typeof LEARNING_INSIGHT_STATUSES)[number];

export const LEARNING_EVIDENCE_LEVELS = [
  "measured",
  "simulated",
  "estimated",
  "observed",
] as const;
export type LearningEvidenceLevel = (typeof LEARNING_EVIDENCE_LEVELS)[number];

export const LEARNING_TRUST_LEVELS = ["low", "medium", "high"] as const;
export type LearningTrustLevel = (typeof LEARNING_TRUST_LEVELS)[number];

export const LEARNING_CANDIDATE_STATUSES = [
  "candidate",
  "recommended",
  "approved_active",
  "rejected",
  "rolled_back",
  "superseded",
] as const;
export type LearningCandidateStatus = (typeof LEARNING_CANDIDATE_STATUSES)[number];

export const LEARNING_EXPERIMENT_KINDS = [
  "offline_comparison",
  "historical_replay",
  "shadow_evaluation",
  "synthetic_benchmark",
] as const;
export type LearningExperimentKind = (typeof LEARNING_EXPERIMENT_KINDS)[number];

// --- Statistische Mindestanforderungen (transparent dokumentiert) -----------
export const LEARNING_MIN_SAMPLES_RECOMMENDATION = 5;
export const LEARNING_MIN_BASELINE_SAMPLES = 5;
export const LEARNING_MIN_IMPROVEMENT = 0.1;
export const LEARNING_MIN_CI_MARGIN = 0.05;
export const LEARNING_MIN_BENCHMARK_CASES = 5;
export const LEARNING_MIN_SIMULATED_IMPROVEMENT = 0.05;
export const LEARNING_MIN_MONITOR_SAMPLES = 5;
export const LEARNING_REGRESSION_MARGIN = 0.05;
export const LEARNING_CONFIDENCE_Z_95 = 1.959963984540054;

export const LEARNING_INSUFFICIENT_MESSAGE =
  "Noch keine ausreichende Datenbasis für eine belastbare Empfehlung.";

export const LEARNING_MONITOR_INSUFFICIENT_MESSAGE =
  "Noch keine ausreichende Datenbasis für eine belastbare Regressionsprüfung.";

export interface LearningOutcomeRow {
  id: string;
  user_id: string;
  mission_id: string;
  evaluation_id: string | null;
  learning_candidate_id: string | null;
  event_key: string;
  revision: number;
  task_type: string;
  task_class: string;
  complexity: "low" | "medium" | "high";
  intent: string;
  strategy_key: string;
  structure_key: string;
  strategy_variant: LedgerVariant;
  goal_excerpt: string | null;
  goal_hash: string | null;
  plan_version: number;
  autonomy_level: string;
  outcome_status: "completed" | "failed";
  passed_checks: boolean;
  success: boolean;
  quality_score: number | string | null;
  cost_eur: number | string;
  duration_ms: number;
  retries: number;
  rework_count: number;
  user_correction_count: number;
  step_count: number;
  failed_step_count: number;
  parallel: boolean;
  models_json: unknown;
  agents_json: unknown;
  tools_json: unknown;
  steps_json: unknown;
  approvals_json: unknown;
  corrections_json: unknown;
  dimensions_json: unknown;
  result_json: unknown;
  evidence_origin: "real_mission";
  created_at: string;
}

export interface LearningStrategyRow {
  id: string;
  user_id: string;
  strategy_key: string;
  structure_key: string;
  label: string;
  task_class: string;
  complexity: "low" | "medium" | "high";
  intent: string;
  variant: LedgerVariant;
  definition_json: Record<string, unknown>;
  first_seen_at: string;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

export interface LearningExperimentRow {
  id: string;
  user_id: string;
  name: string;
  kind: LearningExperimentKind;
  status: "completed" | "insufficient_data" | "failed";
  task_class: string;
  complexity: "low" | "medium" | "high";
  intent: string;
  origin: "synthetic_benchmark" | "historical_outcomes";
  evidence_level: "measured" | "simulated" | "estimated";
  baseline_variant: PlanVariant;
  candidate_variant: PlanVariant;
  baseline_strategy_key: string;
  candidate_strategy_key: string;
  baseline_label: string;
  candidate_label: string;
  case_count: number;
  baseline_score: number | string | null;
  candidate_score: number | string | null;
  comparison_json: Record<string, unknown>;
  config_json: Record<string, unknown>;
  created_at: string;
}

export interface LearningInsightRow {
  id: string;
  user_id: string;
  insight_key: string;
  version: number;
  kind: LearningInsightKind;
  status: LearningInsightStatus;
  task_class: string | null;
  complexity: "low" | "medium" | "high" | null;
  intent: string | null;
  scope: "user";
  subject_key: string;
  trend: "positive" | "negative" | "neutral";
  title: string;
  statement: string;
  origin: string;
  evidence_json: Record<string, unknown>;
  evidence_level: LearningEvidenceLevel;
  data_origin: "real" | "synthetic";
  confidence: number | string | null;
  trust_level: LearningTrustLevel;
  valid_from: string;
  expires_at: string | null;
  recheck_at: string | null;
  contradiction_flag: boolean;
  contradicts: string | null;
  superseded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface LearningCandidateRow {
  id: string;
  user_id: string;
  task_class: string;
  complexity: "low" | "medium" | "high";
  intent: string;
  variant: PlanVariant;
  candidate_strategy_key: string;
  structure_key: string;
  baseline_strategy_key: string | null;
  label: string;
  definition_json: Record<string, unknown>;
  status: LearningCandidateStatus;
  evidence_level: "measured" | "simulated";
  evidence_json: Record<string, unknown>;
  improvement_json: Record<string, unknown>;
  experiment_id: string | null;
  insight_id: string | null;
  approved_by: string | null;
  approved_at: string | null;
  activated_at: string | null;
  rolled_back_at: string | null;
  rollback_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface LearningComparisonGroup {
  task_class: string;
  complexity: "low" | "medium" | "high";
  intent: string;
}

export interface StrategyStats {
  strategy_key: string;
  structure_key: string;
  label: string;
  variant: LedgerVariant;
  task_class: string;
  complexity: "low" | "medium" | "high";
  intent: string;
  n: number;
  successes: number;
  failures: number;
  success_rate: number | null;
  success_rate_wilson_low: number | null;
  success_rate_wilson_high: number | null;
  avg_quality: number | null;
  quality_stddev: number | null;
  avg_cost_eur: number | null;
  avg_latency_ms: number | null;
  avg_duration_ms: number | null;
  avg_retries: number | null;
  avg_rework: number | null;
  data_quality: {
    score: number;
    level: "low" | "medium" | "high";
    missing_fields: string[];
  };
  sufficient: boolean;
  sample_requirement: number;
  message: string | null;
}

export interface StrategyComparison {
  comparison_group: LearningComparisonGroup;
  baseline: StrategyStats;
  candidate: StrategyStats;
  sufficient: boolean;
  verdict: "candidate_better" | "baseline_better" | "inconclusive" | "insufficient_data";
  message: string;
  deltas: {
    success_rate: number | null;
    avg_quality: number | null;
    avg_cost_eur: number | null;
    avg_latency_ms: number | null;
    avg_duration_ms: number | null;
  };
  criteria: {
    min_candidate_samples: number;
    min_baseline_samples: number;
    min_success_rate_improvement: number;
    min_ci_margin: number;
    confidence_level: 0.95;
    candidate_wilson_low: number | null;
    baseline_wilson_high: number | null;
  };
  reasons: string[];
  evidence_level: "measured";
  data_origin: "real";
}
