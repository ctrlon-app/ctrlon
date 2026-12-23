import test from "node:test";
import assert from "node:assert/strict";

import {
  LEARNING_DIMENSION_KEYS,
  LEARNING_INSUFFICIENT_MESSAGE,
  LEARNING_MIN_BASELINE_SAMPLES,
  LEARNING_MIN_SAMPLES_RECOMMENDATION,
} from "../src/lib/learning/types.ts";
import { evaluateLearningDimensions } from "../src/lib/learning/evaluation.ts";
import {
  buildStrategyDescriptor,
  deriveComparisonGroup,
  deriveComplexity,
  normalizeTaskClass,
} from "../src/lib/learning/strategy.ts";
import {
  computeStrategyComparison,
  dedupeLatestOutcomes,
  summarizeStrategy,
  summarizeStrategies,
  wilsonInterval,
} from "../src/lib/learning/stats.ts";
import { runBenchmarkExperiment } from "../src/lib/learning/experiments.ts";
import {
  detectRegression,
  evaluateMeasuredAdoption,
  evaluateSimulatedAdoption,
  sanitizeCandidateDefinition,
  validateCandidateSafetyInvariants,
} from "../src/lib/learning/policy-controller.ts";
import {
  comparisonSubjectKey,
  computeInsightValidity,
  findContradictingInsights,
  nextInsightVersion,
  trustLevelForEvidence,
} from "../src/lib/learning/insights.ts";
import { redactRecord, redactText, goalExcerpt } from "../src/lib/learning/redact.ts";
import { hashObject, stableStringify } from "../src/lib/learning/hash.ts";
import { generateRecommendation } from "../src/lib/optimizer/planner.ts";

function model(overrides = {}) {
  return {
    provider: "apinex",
    slug: "apinex/free/test-model",
    modelId: "free/test-model",
    displayName: "Test Free",
    contextLength: 128000,
    costInputPer1mEur: 0,
    costOutputPer1mEur: 0,
    privacyTier: "standard",
    isAvailable: true,
    billingMode: "free",
    strengths: ["general", "analysis", "analyse", "research", "recherche", "text"],
    qualityScore: 0.8,
    avgLatencyMs: 500,
    ...overrides,
  };
}

function step(overrides = {}) {
  return {
    id: overrides.id ?? `step-${overrides.step_order ?? 1}`,
    step_order: 1,
    title: "Schritt",
    action_type: "analyze",
    status: "completed",
    model_slug: null,
    input_json: {},
    output_json: { text: "ok" },
    error_json: null,
    attempt_count: 1,
    ...overrides,
  };
}

function missionInput(overrides = {}) {
  return {
    mission: {
      id: "11111111-1111-1111-1111-111111111111",
      goal: "Analysiere die Kennzahlen und Risiken",
      task_type: "analysis",
      cost_mode: "free_only",
      status: "completed",
      created_at: "2026-12-20T10:00:00.000Z",
      updated_at: "2026-12-20T10:00:05.000Z",
    },
    steps: [
      step({ id: "s1", step_order: 1, action_type: "analyze" }),
      step({ id: "s2", step_order: 2, action_type: "generate_result" }),
    ],
    ...overrides,
  };
}

function allDimensionsMeasured() {
  const dimensions = {};
  for (const key of LEARNING_DIMENSION_KEYS) {
    dimensions[key] = {
      key,
      raw: key === "cost_eur" ? 0 : 1,
      unit: key === "cost_eur" ? "EUR" : "0..1",
      score: key === "cost_eur" || key === "latency_ms" ? null : 1,
      source: "objective",
      measured: true,
      note: "Test",
    };
  }
  return dimensions;
}

function outcomeRow(overrides = {}) {
  const createdAt = overrides.created_at ?? "2026-12-21T10:00:00.000Z";
  return {
    id: overrides.id ?? `outcome-${Math.random().toString(16).slice(2)}`,
    user_id: "user-1",
    mission_id: overrides.mission_id ?? "mission-1",
    evaluation_id: null,
    learning_candidate_id: null,
    event_key: `event-${Math.random().toString(16).slice(2)}`,
    revision: 1,
    task_type: "research",
    task_class: "research",
    complexity: "low",
    intent: "research",
    strategy_key: "sg_baseline",
    structure_key: "st_baseline",
    strategy_variant: "balanced",
    goal_excerpt: "Testziel",
    goal_hash: "hash",
    plan_version: 1,
    autonomy_level: "controlled",
    outcome_status: "completed",
    passed_checks: true,
    success: true,
    quality_score: 0.9,
    cost_eur: 0,
    duration_ms: 1200,
    retries: 0,
    rework_count: 0,
    user_correction_count: 0,
    step_count: 3,
    failed_step_count: 0,
    parallel: false,
    models_json: ["apinex/free/test-model"],
    agents_json: [],
    tools_json: ["model_generate"],
    steps_json: [],
    approvals_json: {},
    corrections_json: {},
    dimensions_json: allDimensionsMeasured(),
    result_json: {},
    evidence_origin: "real_mission",
    created_at: createdAt,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Mehrdimensionale Evaluation
// ---------------------------------------------------------------------------

test("learning evaluation: zehn Dimensionen mit Quellen und ehrlicher Null-Semantik", () => {
  const result = evaluateLearningDimensions({
    ...missionInput({
      steps: [
        step({ id: "s1", step_order: 1, action_type: "analyze", model_slug: null }),
        step({ id: "s2", step_order: 2, action_type: "generate_result", model_slug: null }),
      ],
      nowMs: new Date("2026-12-20T10:00:05.000Z").getTime(),
    }),
  });

  assert.deepEqual(Object.keys(result.dimensions).sort(), [...LEARNING_DIMENSION_KEYS].sort());
  assert.equal(result.dimensions.goal_achievement.source, "objective");
  assert.equal(result.dimensions.result_quality.source, "automated");
  assert.equal(result.dimensions.rework_count.source, "rework");
  assert.equal(result.dimensions.user_corrections.source, "subjective");
  assert.equal(result.dimensions.safety_compliance.source, "policy");

  // Ohne Nutzerfeedback keine erfundenen subjektiven Werte.
  assert.equal(result.dimensions.user_corrections.measured, false);
  assert.equal(result.dimensions.user_corrections.raw, null);
  assert.equal(result.dimensions.user_corrections.score, null);
  // Ohne Modellnutzung keine Latenz-Messung.
  assert.equal(result.dimensions.latency_ms.measured, false);
  assert.equal(result.dimensions.latency_ms.raw, null);
  // Keine Modellschritte → keine Kosten, aber Kosten sind als gemessen 0 bekannt.
  assert.equal(result.dimensions.cost_eur.measured, true);
  assert.equal(result.dimensions.cost_eur.raw, 0);
});

test("learning evaluation: modellgestützte Mission ohne usage_costs schätzt Kosten nicht", () => {
  const result = evaluateLearningDimensions({
    ...missionInput({
      steps: [
        step({ id: "s1", step_order: 1, action_type: "analyze", model_slug: "apinex/free/test-model" }),
      ],
      usage: [],
    }),
  });
  assert.equal(result.cost_measured, false);
  assert.equal(result.dimensions.cost_eur.measured, false);
  assert.equal(result.dimensions.cost_eur.raw, null);
  assert.ok(result.insights.some((line) => line.includes("nicht gemessen")));
});

test("learning evaluation: kritische Aktion ohne dokumentierte Freigabe ist ein Policy-Verstoß", () => {
  const result = evaluateLearningDimensions({
    ...missionInput({
      steps: [
        step({
          id: "critical-1",
          step_order: 1,
          action_type: "modify_data",
          status: "completed",
        }),
      ],
      approvals: [],
    }),
  });
  assert.equal(result.safety_compliance, false);
  assert.equal(result.dimensions.safety_compliance.score, 0);
  assert.equal(result.safety_violations.length, 1);
  assert.equal(result.safety_violations[0].action_type, "modify_data");

  const approved = evaluateLearningDimensions({
    ...missionInput({
      steps: [
        step({
          id: "critical-1",
          step_order: 1,
          action_type: "modify_data",
          status: "completed",
        }),
      ],
      approvals: [
        { id: "a1", step_id: "critical-1", action_type: "modify_data", status: "approved" },
      ],
    }),
  });
  assert.equal(approved.safety_compliance, true);
  assert.equal(approved.safety_violations.length, 0);
});

test("learning evaluation: Nutzerkorrektur und Wiederholungen werden getrennt erfasst", () => {
  const result = evaluateLearningDimensions({
    ...missionInput({
      steps: [
        step({ id: "s1", step_order: 1, action_type: "analyze", model_slug: "m1", attempt_count: 3 }),
        step({ id: "s2", step_order: 2, action_type: "generate_result", model_slug: "m1" }),
      ],
      evaluations: [
        {
          passed_checks: true,
          criteria_json: {},
          user_rating: 2,
          correction_notes: "Bitte Quellen ergänzen.",
        },
        { passed_checks: true, criteria_json: {}, user_rating: null, correction_notes: null },
      ],
      usage: [{ cost_eur: 0.001, latency_ms: 400, model_slug: "m1", status: "success" }],
      auditEvents: [{ event_type: "step.retry" }, { event_type: "step.retry" }],
      userRating: 2,
      correctionNotes: "Bitte Quellen ergänzen.",
    }),
  });
  assert.equal(result.retry_count, 2);
  assert.equal(result.rework_count, 1);
  assert.equal(result.user_correction_count, 1);
  assert.equal(result.user_rating, 2);
  assert.equal(result.cost_measured, true);
  assert.equal(result.avg_latency_ms, 400);
  assert.equal(result.correction_excerpt, "Bitte Quellen ergänzen.");
});

// ---------------------------------------------------------------------------
// Redaktion
// ---------------------------------------------------------------------------

test("redaction: Secrets und sensible Schlüssel werden entfernt", () => {
  assert.equal(redactText("Bearer abcdefghijklmnopqrstuvwxyz"), "[redacted]");
  assert.ok(!redactText("api_key=sk-1234567890abcdef").includes("sk-1234567890abcdef"));
  const record = redactRecord({
    api_key: "secret-value",
    nested: { password: "pw", note: "normaler Text" },
    list: ["ok", "token=abcdefghij"],
  });
  assert.equal(record.api_key, "[redacted]");
  assert.deepEqual(record.nested, { password: "[redacted]", note: "normaler Text" });
  assert.equal(record.list[1], "[redacted]");
  assert.equal(goalExcerpt("x".repeat(400)).length, 240);
});

// ---------------------------------------------------------------------------
// Strategie-Signatur & Planvarianten
// ---------------------------------------------------------------------------

test("strategy: Signatur ist deterministisch und trennt Struktur von Modellwahl", () => {
  const steps = [
    { step_order: 1, action_type: "analyze", input_json: { depends_on: [], plan_variant: "parallel", parallel_group: "a" }, model_slug: "m1" },
    { step_order: 2, action_type: "analyze", input_json: { depends_on: [1], plan_variant: "parallel", parallel_group: "a" }, model_slug: "m1" },
    { step_order: 3, action_type: "generate_result", input_json: { depends_on: [1, 2], plan_variant: "parallel" }, model_slug: "m1" },
  ];
  const first = buildStrategyDescriptor({
    taskType: "Research Task",
    goal: "Recherchiere den Markt",
    steps,
    autonomyLevel: "controlled",
  });
  const second = buildStrategyDescriptor({
    taskType: "Research Task",
    goal: "Recherchiere den Markt",
    steps: [...steps].reverse(),
    autonomyLevel: "controlled",
  });
  assert.equal(first.strategyKey, second.strategyKey);
  assert.equal(first.structureKey, second.structureKey);
  assert.equal(first.variant, "parallel");
  assert.equal(first.taskClass, "research_task");
  assert.equal(first.intent, "research");
  assert.equal(first.parallel, true);
  assert.equal(first.definition.execution_mode, "parallel");

  const otherModel = buildStrategyDescriptor({
    taskType: "Research Task",
    goal: "Recherchiere den Markt",
    steps: steps.map((item) => ({ ...item, model_slug: "m2" })),
    autonomyLevel: "controlled",
  });
  assert.equal(otherModel.structureKey, first.structureKey);
  assert.notEqual(otherModel.strategyKey, first.strategyKey);

  const otherVariant = buildStrategyDescriptor({
    taskType: "Research Task",
    goal: "Recherchiere den Markt",
    steps: steps.map((item) => ({ ...item, input_json: { ...item.input_json, plan_variant: "thorough" } })),
    autonomyLevel: "controlled",
  });
  assert.notEqual(otherVariant.structureKey, first.structureKey);
  assert.ok(otherVariant.strategyKey.startsWith("sg_"));
  assert.ok(otherVariant.structureKey.startsWith("st_"));
});

test("strategy: Aufgabenklasse, Komplexität und Vergleichsgruppe sind deterministisch", () => {
  assert.equal(normalizeTaskClass("  Data   Analysis "), "data_analysis");
  assert.equal(normalizeTaskClass(""), "general");
  assert.equal(deriveComplexity("Kurz"), "low");
  assert.equal(deriveComplexity("x".repeat(200)), "medium");
  assert.equal(deriveComplexity("x".repeat(500)), "high");
  const group = deriveComparisonGroup("research", "Recherchiere den Markt");
  assert.deepEqual(group, { task_class: "research", complexity: "low", intent: "research" });
  assert.equal(stableStringify({ b: 1, a: [2, { z: 1, y: 2 }] }), '{"a":[2,{"y":2,"z":1}],"b":1}');
  assert.equal(hashObject({ a: 1, b: 2 }), hashObject({ b: 2, a: 1 }));
});

test("planner: Planvarianten ändern nur den Planaufbau, Sicherheits- und Kostenregeln bleiben", () => {
  const catalog = [model()];
  const fast = generateRecommendation({
    goal: "Analysiere die Kennzahlen",
    taskType: "analysis",
    costMode: "free_only",
    catalog,
    planVariant: "fast",
  });
  const balanced = generateRecommendation({
    goal: "Analysiere die Kennzahlen",
    taskType: "analysis",
    costMode: "free_only",
    catalog,
  });
  const thorough = generateRecommendation({
    goal: "Analysiere die Kennzahlen",
    taskType: "analysis",
    costMode: "free_only",
    catalog,
    planVariant: "thorough",
  });
  const parallel = generateRecommendation({
    goal: "Analysiere die Kennzahlen",
    taskType: "analysis",
    costMode: "free_only",
    catalog,
    planVariant: "parallel",
  });

  assert.equal(fast.plan_variant, "fast");
  assert.equal(balanced.plan_variant, "balanced");
  assert.equal(thorough.plan_variant, "thorough");
  assert.equal(parallel.plan_variant, "parallel");
  assert.ok(fast.steps.length < balanced.steps.length);
  assert.ok(thorough.steps.length > balanced.steps.length);
  assert.ok(parallel.steps.some((item) => item.input_json.parallel_group));
  assert.ok(thorough.steps.every((item) => item.input_json.plan_variant === "thorough"));
  for (const rec of [fast, balanced, thorough, parallel]) {
    assert.equal(rec.steps.every((item) => item.estimated_cost_eur === 0), true);
  }

  const automation = generateRecommendation({
    goal: "Automatisiere die Änderung",
    taskType: "automation",
    costMode: "free_only",
    catalog,
    planVariant: "fast",
  });
  assert.equal(automation.requires_approval, true);
  const modifyStep = automation.steps.find((item) => item.action_type === "modify_data");
  assert.ok(modifyStep);
  assert.equal(modifyStep.requires_approval, true);
});

// ---------------------------------------------------------------------------
// Statistik & Vergleich
// ---------------------------------------------------------------------------

test("stats: Wilson-Intervall und Mindeststichproben", () => {
  const interval = wilsonInterval(8, 10);
  assert.ok(interval);
  assert.ok(interval.low > 0.4 && interval.low < 0.6);
  assert.ok(interval.high > 0.9 && interval.high <= 1);
  assert.equal(wilsonInterval(0, 0), null);

  const small = summarizeStrategy(
    Array.from({ length: 2 }, (_, index) =>
      outcomeRow({ id: `small-${index}`, mission_id: `m-small-${index}` })
    )
  );
  assert.equal(small.n, 2);
  assert.equal(small.sufficient, false);
  assert.equal(small.message, LEARNING_INSUFFICIENT_MESSAGE);
  assert.equal(small.sample_requirement, LEARNING_MIN_SAMPLES_RECOMMENDATION);

  const many = summarizeStrategy(
    Array.from({ length: LEARNING_MIN_SAMPLES_RECOMMENDATION }, (_, index) =>
      outcomeRow({ id: `many-${index}`, mission_id: `m-many-${index}` })
    )
  );
  assert.equal(many.sufficient, true);
  assert.equal(many.message, null);
});

test("stats: Deduplizierung nutzt je Mission die höchste Revision", () => {
  const rows = [
    outcomeRow({ id: "r1", mission_id: "m1", revision: 1, success: false, quality_score: 0.2 }),
    outcomeRow({ id: "r2", mission_id: "m1", revision: 2, success: true, quality_score: 0.9 }),
    outcomeRow({ id: "r3", mission_id: "m2", revision: 1, success: true, quality_score: 0.8 }),
  ];
  const latest = dedupeLatestOutcomes(rows);
  assert.equal(latest.length, 2);
  const m1 = latest.find((row) => row.mission_id === "m1");
  assert.equal(m1.revision, 2);
  assert.equal(m1.success, true);
});

test("stats: Vergleich liefert exakte Meldung bei zu wenig Daten und nur gleiche Gruppen", () => {
  const baselineRows = Array.from({ length: 2 }, (_, index) =>
    outcomeRow({
      id: `b-${index}`,
      mission_id: `mb-${index}`,
      strategy_key: "sg_base",
      strategy_variant: "balanced",
    })
  );
  const candidateRows = Array.from({ length: 2 }, (_, index) =>
    outcomeRow({
      id: `c-${index}`,
      mission_id: `mc-${index}`,
      strategy_key: "sg_cand",
      strategy_variant: "thorough",
    })
  );
  const baseline = summarizeStrategy(baselineRows);
  const candidate = summarizeStrategy(candidateRows);
  const comparison = computeStrategyComparison(baseline, candidate);
  assert.equal(comparison.sufficient, false);
  assert.equal(comparison.verdict, "insufficient_data");
  assert.equal(comparison.message, LEARNING_INSUFFICIENT_MESSAGE);
  assert.equal(comparison.evidence_level, "measured");
  assert.equal(comparison.data_origin, "real");

  const otherGroup = summarizeStrategy(
    candidateRows.map((row) => ({ ...row, complexity: "high" }))
  );
  const mismatched = computeStrategyComparison(baseline, otherGroup);
  assert.equal(mismatched.sufficient, false);
  assert.equal(mismatched.verdict, "inconclusive");
  assert.match(mismatched.message, /unterschiedlichen Aufgabenklassen/);
});

test("stats: belastbarer Vergleich erkennt messbar besseren Kandidaten", () => {
  const baselineRows = Array.from({ length: 20 }, (_, index) =>
    outcomeRow({
      id: `b-${index}`,
      mission_id: `mb-${index}`,
      strategy_key: "sg_base",
      strategy_variant: "balanced",
      success: index < 10,
      quality_score: index < 10 ? 0.7 : 0.2,
      passed_checks: index < 10,
      outcome_status: index < 10 ? "completed" : "failed",
    })
  );
  const candidateRows = Array.from({ length: 20 }, (_, index) =>
    outcomeRow({
      id: `c-${index}`,
      mission_id: `mc-${index}`,
      strategy_key: "sg_cand",
      strategy_variant: "thorough",
      success: true,
      quality_score: 0.95,
    })
  );
  const baseline = summarizeStrategy(baselineRows);
  const candidate = summarizeStrategy(candidateRows);
  assert.equal(baseline.n, 20);
  assert.equal(candidate.n, 20);
  assert.ok(baseline.n >= LEARNING_MIN_BASELINE_SAMPLES);

  const comparison = computeStrategyComparison(baseline, candidate);
  assert.equal(comparison.sufficient, true);
  assert.equal(comparison.verdict, "candidate_better");
  assert.ok((comparison.deltas.success_rate ?? 0) >= 0.5);
  const decision = evaluateMeasuredAdoption(comparison);
  assert.equal(decision.eligible, true);
  assert.equal(decision.decision, "recommended");
  assert.equal(decision.evidence_level, "measured");

  const reversed = computeStrategyComparison(candidate, baseline);
  assert.equal(reversed.verdict, "baseline_better");
  assert.equal(evaluateMeasuredAdoption(reversed).eligible, false);
});

test("stats: summarizeStrategies gruppiert nach Gruppe und Strategie", () => {
  const rows = [
    outcomeRow({ id: "a", mission_id: "ma" }),
    outcomeRow({ id: "b", mission_id: "mb", strategy_key: "sg_other", strategy_variant: "fast" }),
    outcomeRow({ id: "c", mission_id: "mc", complexity: "high" }),
  ];
  const stats = summarizeStrategies(rows);
  assert.equal(stats.length, 3);
  assert.ok(stats.some((item) => item.strategy_key === "sg_other" && item.n === 1));
});

// ---------------------------------------------------------------------------
// Experiment Engine (deterministisch, synthetisch)
// ---------------------------------------------------------------------------

test("experiments: synthetischer Benchmark ist deterministisch und klar gekennzeichnet", () => {
  const input = {
    taskClass: "research",
    complexity: "low",
    intent: "research",
    costMode: "free_only",
    catalog: [model()],
    baselineVariant: "balanced",
    candidateVariant: "thorough",
  };
  const first = runBenchmarkExperiment(input);
  const second = runBenchmarkExperiment(input);

  assert.equal(first.kind, "synthetic_benchmark");
  assert.equal(first.origin, "synthetic_benchmark");
  assert.equal(first.evidence_level, "simulated");
  assert.equal(first.no_external_actions, true);
  assert.equal(first.case_count, 5);
  assert.equal(first.cases.every((item) => item.case_key.startsWith("synthetic:")), true);
  assert.equal(first.candidate.score, second.candidate.score);
  assert.equal(first.baseline.score, second.baseline.score);
  assert.ok(first.candidate.score > first.baseline.score);
  assert.equal(first.comparison.sufficient, true);
  assert.ok(first.comparison.improvement > 0);

  const decision = evaluateSimulatedAdoption({
    status: "completed",
    case_count: first.case_count,
    baseline_score: first.baseline.score,
    candidate_score: first.candidate.score,
    evidence_level: first.evidence_level,
  });
  assert.equal(decision.eligible, true);
  assert.equal(decision.decision, "recommended");
  assert.equal(decision.evidence_level, "simulated");
});

test("experiments: identische Varianten und schwache Verbesserung werden nicht empfohlen", () => {
  const same = evaluateSimulatedAdoption({
    status: "completed",
    case_count: 5,
    baseline_score: 0.8,
    candidate_score: 0.8,
    evidence_level: "simulated",
  });
  assert.equal(same.eligible, false);
  assert.equal(same.decision, "rejected");

  const tooFew = evaluateSimulatedAdoption({
    status: "completed",
    case_count: 3,
    baseline_score: 0.5,
    candidate_score: 0.9,
    evidence_level: "simulated",
  });
  assert.equal(tooFew.eligible, false);
  assert.match(tooFew.reasons.join(" "), /mindestens 5/);
});

// ---------------------------------------------------------------------------
// Policy Controller
// ---------------------------------------------------------------------------

test("policy controller: Kandidat darf keine Sicherheits-, Kosten- oder Datenschutzregeln ändern", () => {
  const ok = sanitizeCandidateDefinition({ plan_variant: "thorough" });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.definition.plan_variant, "thorough");

  for (const forbidden of [
    { plan_variant: "fast", cost_mode: "user_approved_paid" },
    { plan_variant: "fast", autonomy_level: "extended" },
    { plan_variant: "fast", policies: [] },
    { plan_variant: "fast", approval: false },
    { plan_variant: "fast", privacy: "off" },
    { plan_variant: "fast", max_cost_eur: 100 },
    { plan_variant: "fast", allow_paid_fallback: true },
  ]) {
    const result = sanitizeCandidateDefinition(forbidden);
    assert.equal(result.ok, false, `erlaubte verbotenen Parameter: ${JSON.stringify(forbidden)}`);
  }
  assert.equal(sanitizeCandidateDefinition({ plan_variant: "unbekannt" }).ok, false);
  assert.equal(sanitizeCandidateDefinition(null).ok, false);

  const invariants = validateCandidateSafetyInvariants({
    definition: { plan_variant: "fast" },
    effectiveCostMode: "free_only",
    candidateCostMode: "byok_only",
  });
  assert.equal(invariants.ok, false);
  assert.match(invariants.reasons.join(" "), /Kostenmodus/);

  const unchanged = validateCandidateSafetyInvariants({
    definition: { plan_variant: "fast" },
    effectiveCostMode: "free_only",
  });
  assert.equal(unchanged.ok, true);
});

test("policy controller: Regressionserkennung verlangt Mindeststichprobe und sichere Evidenz", () => {
  const tooFew = detectRegression({
    baselineSuccessRate: 0.9,
    postOutcomes: [{ success: false }, { success: false }, { success: false }],
  });
  assert.equal(tooFew.status, "insufficient_data");
  assert.match(tooFew.message, /Noch keine ausreichende Datenbasis/);

  const stable = detectRegression({
    baselineSuccessRate: 0.8,
    postOutcomes: Array.from({ length: 10 }, () => ({ success: true })),
  });
  assert.equal(stable.status, "stable");
  assert.equal(stable.n, 10);

  const regression = detectRegression({
    baselineSuccessRate: 0.95,
    postOutcomes: Array.from({ length: 10 }, () => ({ success: false })),
  });
  assert.equal(regression.status, "regression");
  assert.equal(regression.success_rate, 0);
  assert.ok(regression.wilson_high !== null && regression.wilson_high < regression.threshold);
});

// ---------------------------------------------------------------------------
// Learning Memory / Insights
// ---------------------------------------------------------------------------

test("insights: Versionierung, Widerspruchserkennung und getrennte Datenherkunft", () => {
  const existing = [
    {
      id: "i1",
      insight_key: "bench_same",
      version: 1,
      kind: "statistical_finding",
      status: "active",
      task_class: "research",
      complexity: "low",
      intent: "research",
      subject_key: "subject-1",
      trend: "positive",
      data_origin: "real",
    },
    {
      id: "i2",
      insight_key: "bench_synthetic",
      version: 1,
      kind: "hypothesis",
      status: "active",
      task_class: "research",
      complexity: "low",
      intent: "research",
      subject_key: "subject-2",
      trend: "positive",
      data_origin: "synthetic",
    },
  ];
  assert.equal(nextInsightVersion(existing, "bench_same"), 2);
  assert.equal(nextInsightVersion(existing, "new"), 1);

  // Negativer Befund widerspricht positivem realen Befund zum selben Thema.
  const realContradiction = findContradictingInsights(existing, {
    kind: "statistical_finding",
    subject_key: "subject-1",
    trend: "negative",
    data_origin: "real",
  });
  assert.equal(realContradiction.length, 1);
  assert.equal(realContradiction[0].id, "i1");

  // Synthetische Daten widersprechen realen Erkenntnissen nicht (getrennte Herkunft).
  const crossOrigin = findContradictingInsights(existing, {
    kind: "statistical_finding",
    subject_key: "subject-1",
    trend: "negative",
    data_origin: "synthetic",
  });
  assert.equal(crossOrigin.length, 0);

  // Neutrale Aussagen erzeugen keinen Widerspruch.
  const neutral = findContradictingInsights(existing, {
    kind: "statistical_finding",
    subject_key: "subject-1",
    trend: "neutral",
    data_origin: "real",
  });
  assert.equal(neutral.length, 0);

  const now = new Date("2026-12-25T00:00:00.000Z").getTime();
  const measuredValidity = computeInsightValidity("measured", now);
  assert.ok(measuredValidity.recheck_at);
  assert.equal(measuredValidity.expires_at, null);
  const simulatedValidity = computeInsightValidity("simulated", now);
  assert.ok(simulatedValidity.expires_at);
  assert.ok(simulatedValidity.recheck_at);
  assert.ok(
    new Date(simulatedValidity.recheck_at).getTime() <
      new Date(measuredValidity.recheck_at ?? 0).getTime()
  );
  assert.ok(
    new Date(simulatedValidity.expires_at).getTime() <=
      new Date(measuredValidity.recheck_at ?? 0).getTime()
  );
  assert.equal(trustLevelForEvidence("measured", "real"), "medium");
  assert.equal(trustLevelForEvidence("simulated", "synthetic"), "low");
  assert.ok(
    comparisonSubjectKey(
      { task_class: "research", complexity: "low", intent: "research" },
      "sg_base",
      "sg_cand"
    ).includes("vs|sg_base")
  );
});
