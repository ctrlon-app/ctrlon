import type {
  LearningComparisonGroup,
  LearningEvidenceLevel,
  LearningInsightKind,
  LearningTrustLevel,
} from "./types.ts";

export interface InsightLike {
  id: string;
  insight_key: string;
  version: number;
  kind: LearningInsightKind;
  status: string;
  task_class: string | null;
  complexity: string | null;
  intent: string | null;
  subject_key: string;
  trend: string;
  data_origin: string;
  created_at?: string;
}

export function comparisonSubjectKey(
  group: LearningComparisonGroup,
  baselineStrategyKey: string,
  candidateStrategyKey: string
): string {
  return `strategy:${group.task_class}|${group.complexity}|${group.intent}|${candidateStrategyKey}|vs|${baselineStrategyKey}`.slice(
    0,
    200
  );
}

export function trendForVerdict(
  verdict: "candidate_better" | "baseline_better" | "inconclusive" | "insufficient_data"
): "positive" | "negative" | "neutral" {
  if (verdict === "candidate_better") return "positive";
  if (verdict === "baseline_better") return "negative";
  return "neutral";
}

const CONTRADICTION_KINDS = new Set<LearningInsightKind>([
  "statistical_finding",
  "validated_recommendation",
  "hypothesis",
]);

/**
 * Erkennt widersprüchliche aktive Erkenntnisse derselben Evidenzart
 * (real vs. synthetisch getrennt) zum selben Thema. Widersprüche werden
 * markiert und beide Erkenntnisse bleiben nachvollziehbar erhalten.
 */
export function findContradictingInsights<T extends InsightLike>(
  existing: T[],
  candidate: {
    kind: LearningInsightKind;
    subject_key: string;
    trend: "positive" | "negative" | "neutral";
    data_origin: "real" | "synthetic";
  }
): T[] {
  if (candidate.trend === "neutral" || !CONTRADICTION_KINDS.has(candidate.kind)) {
    return [];
  }
  const opposite = candidate.trend === "positive" ? "negative" : "positive";
  return existing.filter(
    (item) =>
      item.status === "active" &&
      item.subject_key === candidate.subject_key &&
      item.trend === opposite &&
      item.data_origin === candidate.data_origin &&
      CONTRADICTION_KINDS.has(item.kind)
  );
}

export function nextInsightVersion(
  existing: Array<{ insight_key: string; version: number }>,
  insightKey: string
): number {
  const versions = existing
    .filter((item) => item.insight_key === insightKey)
    .map((item) => Number(item.version) || 0);
  return versions.length > 0 ? Math.max(...versions) + 1 : 1;
}

export function computeInsightValidity(
  evidenceLevel: LearningEvidenceLevel,
  nowMs: number = Date.now()
): { expires_at: string | null; recheck_at: string | null } {
  const day = 24 * 60 * 60 * 1000;
  if (evidenceLevel === "observed") {
    return {
      recheck_at: new Date(nowMs + 180 * day).toISOString(),
      expires_at: null,
    };
  }
  if (evidenceLevel === "measured") {
    return {
      recheck_at: new Date(nowMs + 90 * day).toISOString(),
      expires_at: null,
    };
  }
  // simulated / estimated: kurzlebig, ausdrücklich als nicht empirisch gültig
  return {
    recheck_at: new Date(nowMs + 30 * day).toISOString(),
    expires_at: new Date(nowMs + 90 * day).toISOString(),
  };
}

export function trustLevelForEvidence(
  evidenceLevel: LearningEvidenceLevel,
  dataOrigin: "real" | "synthetic"
): LearningTrustLevel {
  if (evidenceLevel === "measured" && dataOrigin === "real") return "medium";
  if (evidenceLevel === "observed") return "medium";
  return "low";
}
