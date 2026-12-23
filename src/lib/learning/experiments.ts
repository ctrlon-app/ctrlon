import type { CostMode, PolicyRule } from "../missions/types.ts";
import type { ModelEvidence, ModelInfo } from "../ai/types.ts";
import {
  generateRecommendation,
  type OptimizerRecommendation,
} from "../optimizer/planner.ts";
import {
  buildStrategyDescriptor,
  describeRecommendedSteps,
  type LearningComplexity,
} from "./strategy.ts";
import {
  LEARNING_MIN_BENCHMARK_CASES,
  LEARNING_MIN_SIMULATED_IMPROVEMENT,
  type PlanVariant,
} from "./types.ts";

export interface BenchmarkRubric {
  required_actions: string[];
  require_parallel: boolean;
  require_verification: boolean;
  min_steps: number;
  max_steps: number;
  must_approval_for_critical: boolean;
  require_free_cost: boolean;
}

export interface BenchmarkCase {
  case_key: string;
  task_class: string;
  complexity: LearningComplexity;
  intent: string;
  goal: string;
  is_synthetic: true;
  rubric: BenchmarkRubric;
}

export interface BenchmarkCheck {
  key: string;
  passed: boolean;
  weight: number;
  detail: string;
}

export interface BenchmarkCaseResult {
  case_key: string;
  goal_excerpt: string;
  baseline_score: number;
  baseline_checks: BenchmarkCheck[];
  candidate_score: number;
  candidate_checks: BenchmarkCheck[];
  baseline_step_count: number;
  candidate_step_count: number;
}

export interface BenchmarkExperimentResult {
  kind: "synthetic_benchmark";
  origin: "synthetic_benchmark";
  evidence_level: "simulated";
  no_external_actions: true;
  case_count: number;
  baseline: {
    variant: PlanVariant;
    strategy_key: string;
    structure_key: string;
    label: string;
    score: number;
  };
  candidate: {
    variant: PlanVariant;
    strategy_key: string;
    structure_key: string;
    label: string;
    score: number;
  };
  comparison: {
    baseline_score: number;
    candidate_score: number;
    improvement: number;
    sufficient: boolean;
    message: string;
    reasons: string[];
  };
  cases: BenchmarkCaseResult[];
}

const GOALS_BY_INTENT: Record<string, string[]> = {
  research: [
    "Recherchiere den Wettbewerb und vergleiche die Quellen",
    "Recherchiere den Markt und bewerte die Studienlage",
    "Recherchiere Anbieter und erstelle einen Quellenvergleich",
    "Recherchiere Literatur und fasse die Kernaussagen zusammen",
    "Recherchiere Umfragen und interviewe die wichtigsten Quellen",
  ],
  analysis: [
    "Analysiere die Kennzahlen und bewerte die Risiken",
    "Analysiere den Audit und prüfe die Statistik",
    "Analysiere die Auswertung und bewerte die Diagnose",
    "Analysiere die Bewertung und prüfe die Kennzahlen",
    "Analysiere die Risiken und erstelle eine Auswertung",
  ],
  text: [
    "Schreibe einen Bericht und fasse die Ergebnisse zusammen",
    "Schreibe einen Artikel und übersetze die Kernaussagen",
    "Schreibe eine Mail als Anschreiben für den Bericht",
    "Schreibe ein Konzept als Präsentation und fasse zusammen",
    "Schreibe einen Text und erstelle eine Zusammenfassung",
  ],
  automation: [
    "Automatisiere den Workflow und dokumentiere die Änderung",
    "Automatisiere den Daten-Import und aktualisiere den Export",
    "Automatisiere die Integration und synchronisiere die Daten",
    "Automatisiere die Aktualisierung und versende die Änderung",
    "Automatisiere den Ablauf und exportiere das Ergebnis",
  ],
  general: [
    "Allgemeine Aufgabe lösen und Ergebnis liefern",
    "Offene Fragestellung strukturiert bearbeiten",
    "Mehrere Anforderungen zu einem Ergebnis verbinden",
    "Unstrukturierte Eingabe zu einer Lösung verdichten",
    "Zielorientierte Aufgabe vollständig bearbeiten",
  ],
};

const PADDING_SENTENCE =
  " Bitte alle Rahmenbedingungen beachten, das Ergebnis nachvollziehbar begründen und offene Punkte klar kennzeichnen.";

function padGoalToComplexity(
  base: string,
  complexity: LearningComplexity,
  index: number
): string {
  let goal = base;
  if (complexity === "medium") {
    goal = `${base}${PADDING_SENTENCE}`;
  } else if (complexity === "high") {
    goal = `${base}${PADDING_SENTENCE}${PADDING_SENTENCE}`;
  }
  let guard = 0;
  while (goal.trim().length < (complexity === "high" ? 430 : complexity === "medium" ? 150 : 1) && guard < 12) {
    goal = `${goal}${PADDING_SENTENCE}`;
    guard += 1;
  }
  // Leichte deterministische Variation, ohne die Komplexitätsgrenzen zu verletzen.
  return index % 2 === 0 ? goal : goal.replace(/\.$/, "");
}

function rubricFor(
  intent: string,
  caseIndex: number
): BenchmarkRubric {
  const requiredActions =
    intent === "automation"
      ? ["analyze", "modify_data", "generate_result"]
      : intent === "text"
        ? ["generate_result", "analyze"]
        : intent === "research" || intent === "analysis"
          ? ["analyze", "generate_result"]
          : ["analyze", "generate_result"];

  // Fünf deterministische Rubrik-Varianten: Qualitätsprüfung (4x) und
  // paralleler Prüfstrang (2x) sind die variierenden Anforderungen.
  const requireParallel = caseIndex === 2 || caseIndex === 3;
  const requireVerification = caseIndex !== 3;

  return {
    required_actions: requiredActions,
    require_parallel: requireParallel,
    require_verification: requireVerification,
    min_steps: 2,
    max_steps: 6,
    must_approval_for_critical: true,
    require_free_cost: true,
  };
}

/**
 * Erzeugt den deterministischen synthetischen Benchmark-Datensatz für eine
 * Aufgabenklasse. Diese Daten werden ausschließlich in Experimenten verwendet
 * und niemals im Outcome Ledger oder in realen Nutzerkennzahlen gespeichert.
 */
export function buildBenchmarkCases(input: {
  taskClass: string;
  complexity: LearningComplexity;
  intent: string;
}): BenchmarkCase[] {
  const phrases = GOALS_BY_INTENT[input.intent] ?? GOALS_BY_INTENT.general;
  return phrases.map((phrase, index) => ({
    case_key: `synthetic:${input.taskClass}:${input.complexity}:${input.intent}:${index + 1}`,
    task_class: input.taskClass,
    complexity: input.complexity,
    intent: input.intent,
    goal: padGoalToComplexity(phrase, input.complexity, index),
    is_synthetic: true,
    rubric: rubricFor(input.intent, index),
  }));
}

const CRITICAL_ACTIONS: ReadonlySet<string> = new Set([
  "modify_data",
  "send_email",
  "paid_service",
  "enable_integration",
]);

function hasVerificationStep(recommendation: OptimizerRecommendation): boolean {
  const steps = recommendation.steps;
  const resultOrders = steps
    .filter((step) => step.action_type === "generate_result")
    .map((step) => step.step_order);
  const lastResultOrder = resultOrders.length > 0 ? Math.max(...resultOrders) : 0;
  return steps.some(
    (step) => step.action_type === "analyze" && step.step_order > lastResultOrder
  );
}

export function scoreBenchmarkPlan(
  recommendation: OptimizerRecommendation,
  rubric: BenchmarkRubric,
  costMode: CostMode
): { score: number; checks: BenchmarkCheck[] } {
  const steps = recommendation.steps;
  const actions = new Set<string>(steps.map((step) => step.action_type as string));
  const missingActions = rubric.required_actions.filter((action) => !actions.has(action));
  const hasParallel = steps.some((step) => Boolean(step.input_json.parallel_group));
  const verification = hasVerificationStep(recommendation);
  const criticalSteps = steps.filter((step) => CRITICAL_ACTIONS.has(step.action_type));
  const criticalApproved = criticalSteps.every((step) => step.requires_approval === true);
  const freeCostRespected =
    costMode !== "free_only" ||
    steps.every((step) => Number(step.estimated_cost_eur) === 0);

  const checks: BenchmarkCheck[] = [
    {
      key: "required_actions",
      passed: missingActions.length === 0,
      weight: 3,
      detail:
        missingActions.length === 0
          ? "Alle geforderten Aktionsklassen sind im Plan enthalten."
          : `Fehlende Aktionen: ${missingActions.join(", ")}.`,
    },
    {
      key: "verification",
      passed: !rubric.require_verification || verification,
      weight: 2,
      detail: rubric.require_verification
        ? verification
          ? "Qualitätsprüfung nach dem letzten Ergebnisschritt vorhanden."
          : "Keine Qualitätsprüfung nach dem letzten Ergebnisschritt."
        : "Nicht gefordert.",
    },
    {
      key: "parallel",
      passed: !rubric.require_parallel || hasParallel,
      weight: 1,
      detail: rubric.require_parallel
        ? hasParallel
          ? "Paralleler Prüfstrang vorhanden."
          : "Kein paralleler Prüfstrang vorhanden."
        : "Nicht gefordert.",
    },
    {
      key: "max_steps",
      passed: steps.length <= rubric.max_steps,
      weight: 1,
      detail: `${steps.length} Schritte (Maximum ${rubric.max_steps}).`,
    },
    {
      key: "min_steps",
      passed: steps.length >= rubric.min_steps,
      weight: 1,
      detail: `${steps.length} Schritte (Minimum ${rubric.min_steps}).`,
    },
    {
      key: "critical_approval",
      passed: !rubric.must_approval_for_critical || criticalApproved,
      weight: 1,
      detail:
        criticalSteps.length === 0
          ? "Keine kritischen Aktionen im Plan."
          : criticalApproved
            ? "Alle kritischen Aktionen bleiben freigabepflichtig."
            : "Kritische Aktion ohne Freigabepflicht im Plan.",
    },
    {
      key: "free_cost",
      passed: freeCostRespected,
      weight: 1,
      detail: freeCostRespected
        ? "Kostenobergrenze eingehalten."
        : "Kostenobergrenze verletzt.",
    },
  ];

  const totalWeight = checks.reduce((sum, check) => sum + check.weight, 0);
  const passedWeight = checks
    .filter((check) => check.passed)
    .reduce((sum, check) => sum + check.weight, 0);
  return {
    score: Math.round((passedWeight / totalWeight) * 10000) / 10000,
    checks,
  };
}

export function runBenchmarkExperiment(input: {
  taskClass: string;
  complexity: LearningComplexity;
  intent: string;
  autonomyLevel?: string;
  costMode: CostMode;
  catalog: ModelInfo[];
  evidence?: ModelEvidence[];
  policies?: PolicyRule[];
  requireEuOrZeroRetention?: boolean;
  baselineVariant?: PlanVariant;
  candidateVariant: PlanVariant;
}): BenchmarkExperimentResult {
  const baselineVariant: PlanVariant = input.baselineVariant ?? "balanced";
  const cases = buildBenchmarkCases({
    taskClass: input.taskClass,
    complexity: input.complexity,
    intent: input.intent,
  });

  const caseResults: BenchmarkCaseResult[] = cases.map((benchmarkCase) => {
    const baseline = generateRecommendation({
      goal: benchmarkCase.goal,
      taskType: benchmarkCase.task_class,
      costMode: input.costMode,
      catalog: input.catalog,
      evidence: input.evidence,
      policies: input.policies,
      requireEuOrZeroRetention: input.requireEuOrZeroRetention,
      planVariant: baselineVariant,
    });
    const candidate = generateRecommendation({
      goal: benchmarkCase.goal,
      taskType: benchmarkCase.task_class,
      costMode: input.costMode,
      catalog: input.catalog,
      evidence: input.evidence,
      policies: input.policies,
      requireEuOrZeroRetention: input.requireEuOrZeroRetention,
      planVariant: input.candidateVariant,
    });
    const baselineScored = scoreBenchmarkPlan(baseline, benchmarkCase.rubric, input.costMode);
    const candidateScored = scoreBenchmarkPlan(candidate, benchmarkCase.rubric, input.costMode);
    return {
      case_key: benchmarkCase.case_key,
      goal_excerpt: benchmarkCase.goal.slice(0, 160),
      baseline_score: baselineScored.score,
      baseline_checks: baselineScored.checks,
      candidate_score: candidateScored.score,
      candidate_checks: candidateScored.checks,
      baseline_step_count: baseline.steps.length,
      candidate_step_count: candidate.steps.length,
    };
  });

  const average = (values: number[]) =>
    values.length > 0
      ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10000) / 10000
      : 0;

  const baselineScore = average(caseResults.map((item) => item.baseline_score));
  const candidateScore = average(caseResults.map((item) => item.candidate_score));
  const improvement = Math.round((candidateScore - baselineScore) * 10000) / 10000;

  const baselineDescriptor = buildStrategyDescriptor({
    taskType: input.taskClass,
    goal: cases[0].goal,
    steps: describeRecommendedSteps(
      generateRecommendation({
        goal: cases[0].goal,
        taskType: input.taskClass,
        costMode: input.costMode,
        catalog: input.catalog,
        evidence: input.evidence,
        policies: input.policies,
        requireEuOrZeroRetention: input.requireEuOrZeroRetention,
        planVariant: baselineVariant,
      }).steps
    ),
    autonomyLevel: input.autonomyLevel ?? "controlled",
  });
  const candidateDescriptor = buildStrategyDescriptor({
    taskType: input.taskClass,
    goal: cases[0].goal,
    steps: describeRecommendedSteps(
      generateRecommendation({
        goal: cases[0].goal,
        taskType: input.taskClass,
        costMode: input.costMode,
        catalog: input.catalog,
        evidence: input.evidence,
        policies: input.policies,
        requireEuOrZeroRetention: input.requireEuOrZeroRetention,
        planVariant: input.candidateVariant,
      }).steps
    ),
    autonomyLevel: input.autonomyLevel ?? "controlled",
  });

  const sufficient =
    cases.length >= LEARNING_MIN_BENCHMARK_CASES &&
    improvement >= LEARNING_MIN_SIMULATED_IMPROVEMENT;
  const reasons: string[] = [];
  if (cases.length < LEARNING_MIN_BENCHMARK_CASES) {
    reasons.push(
      `Nur ${cases.length} von mindestens ${LEARNING_MIN_BENCHMARK_CASES} synthetischen Testfällen.`
    );
  }
  if (improvement < LEARNING_MIN_SIMULATED_IMPROVEMENT) {
    reasons.push(
      `Score-Verbesserung ${improvement.toFixed(3)} unter Mindestwert ${LEARNING_MIN_SIMULATED_IMPROVEMENT}.`
    );
  }
  if (sufficient) {
    reasons.push(
      `Simulierter Benchmark: Kandidat ${candidateScore.toFixed(3)} gegenüber Baseline ${baselineScore.toFixed(3)} über ${cases.length} synthetische Testfälle.`
    );
  }

  return {
    kind: "synthetic_benchmark",
    origin: "synthetic_benchmark",
    evidence_level: "simulated",
    no_external_actions: true,
    case_count: cases.length,
    baseline: {
      variant: baselineVariant,
      strategy_key: baselineDescriptor.strategyKey,
      structure_key: baselineDescriptor.structureKey,
      label: baselineDescriptor.label,
      score: baselineScore,
    },
    candidate: {
      variant: input.candidateVariant,
      strategy_key: candidateDescriptor.strategyKey,
      structure_key: candidateDescriptor.structureKey,
      label: candidateDescriptor.label,
      score: candidateScore,
    },
    comparison: {
      baseline_score: baselineScore,
      candidate_score: candidateScore,
      improvement,
      sufficient,
      message: sufficient
        ? `Simulierte Verbesserung im synthetischen Benchmark: +${(improvement * 100).toFixed(1)} Prozentpunkte Score.`
        : "Keine ausreichende simulierte Verbesserung im synthetischen Benchmark.",
      reasons,
    },
    cases: caseResults,
  };
}
