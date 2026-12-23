import test from "node:test";
import assert from "node:assert/strict";

import {
  detectIntent,
  generateRecommendation,
} from "../src/lib/optimizer/planner.ts";
import {
  buildMemoryContext,
  buildMemoryDraft,
  selectRelevantMemories,
} from "../src/lib/optimizer/memory.ts";
import {
  buildKnowledgeContext,
  searchKnowledge,
} from "../src/lib/optimizer/knowledge.ts";
import { evaluateOutcome } from "../src/lib/optimizer/outcome.ts";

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

test("planner: Intent-Erkennung über Aufgabentyp und Stichworte", () => {
  assert.equal(detectIntent("Recherchiere den Markt", "general"), "research");
  assert.equal(detectIntent("Analysiere die Kennzahlen", "general"), "analysis");
  assert.equal(detectIntent("Schreibe einen Bericht", "general"), "text");
  assert.equal(detectIntent("Automatisiere den Import", "general"), "automation");
  assert.equal(detectIntent("Hilf mir irgendwie", "general"), "general");
  assert.equal(detectIntent("Irgendwas", "recherche"), "research");
});

test("planner: Recherche-Plan enthält Abhängigkeiten und parallele Stränge", () => {
  const recommendation = generateRecommendation({
    goal: "Recherchiere den Wettbewerb und vergleiche Quellen",
    taskType: "general",
    costMode: "free_only",
    catalog: [model()],
  });
  assert.equal(recommendation.detected_intent, "Recherche");
  assert.ok(recommendation.steps.length >= 3);
  const parallel = recommendation.steps.filter(
    (step) => step.input_json.parallel_group
  );
  assert.equal(parallel.length, 2);
  assert.deepEqual(
    recommendation.steps.map((step) => step.step_order),
    [1, 2, 3, 4]
  );
  assert.deepEqual(recommendation.steps[3].input_json.depends_on, [2, 3]);
  assert.equal(recommendation.steps.every((step) => step.model_slug !== null), true);
  assert.equal(recommendation.steps.every((step) => step.estimated_cost_eur === 0), true);
  assert.equal(recommendation.requires_approval, false);
  assert.equal(recommendation.alternatives.length, 2);
});

test("planner: free_only blockiert kostenpflichtige Modelle im Plan", () => {
  const paid = model({
    provider: "ai_gateway",
    slug: "ai_gateway/openai/gpt-4o-mini",
    modelId: "openai/gpt-4o-mini",
    billingMode: "paid",
    costInputPer1mEur: 0.15,
    costOutputPer1mEur: 0.6,
    isAvailable: true,
  });
  const recommendation = generateRecommendation({
    goal: "Erstelle eine Analyse",
    taskType: "analyse",
    costMode: "free_only",
    catalog: [paid],
  });
  assert.equal(
    recommendation.steps.every((step) => step.model_slug === null),
    true
  );
  assert.ok(recommendation.notes.length > 0);
});

test("planner: Automatisierungsplan enthält freigabepflichtige Änderung", () => {
  const recommendation = generateRecommendation({
    goal: "Automatisiere eine Datenänderung",
    taskType: "automatisierung",
    costMode: "free_only",
    catalog: [model()],
  });
  const modifyStep = recommendation.steps.find(
    (step) => step.action_type === "modify_data"
  );
  assert.ok(modifyStep);
  assert.equal(modifyStep.requires_approval, true);
  assert.equal(recommendation.requires_approval, true);
});

test("memory: Entwurf, Relevanz und Kontext", () => {
  const draft = buildMemoryDraft({
    goal: "Marktanalyse für Deutschland",
    taskType: "analyse",
    costMode: "free_only",
    steps: [
      { step_order: 1, title: "Rahmen", action_type: "analyze", input_json: {} },
      {
        step_order: 2,
        title: "Analyse",
        action_type: "analyze",
        input_json: { depends_on: [1] },
      },
    ],
    passedChecks: true,
    qualityScore: 0.8,
    sourceMissionId: "m1",
  });
  assert.equal(draft.title, "Marktanalyse für Deutschland");
  assert.deepEqual(draft.planTemplateJson.steps[1].depends_on, [1]);
  assert.equal(draft.preferencesJson.successful, true);
  assert.ok(draft.confidence > 0.7);

  const memories = [
    {
      id: "mem1",
      title: "Marktanalyse Deutschland",
      task_type: "analyse",
      version: 2,
      plan_template_json: { steps: [{ title: "Rahmen" }] },
      preferences_json: {},
      confidence: 0.8,
      is_active: true,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "mem2",
      title: "Inaktiv",
      task_type: "analyse",
      version: 1,
      plan_template_json: {},
      preferences_json: {},
      confidence: 0.9,
      is_active: false,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
  ];
  const nowMs = new Date("2026-01-10T00:00:00.000Z").getTime();
  const selected = selectRelevantMemories(memories, {
    query: "Marktanalyse Deutschland",
    taskType: "analyse",
    limit: 5,
    nowMs,
  });
  assert.equal(selected.length, 1);
  assert.equal(selected[0].memory.id, "mem1");
  assert.ok(selected[0].score > 4);
  const context = buildMemoryContext(selected);
  assert.match(context, /Marktanalyse Deutschland/);
  assert.match(context, /Rahmen/);
});

test("knowledge: Suche bewertet Titel stärker und ignoriert inaktive Einträge", () => {
  const base = {
    user_id: "u1",
    kind: "note",
    source_url: null,
    tags: null,
    mission_id: null,
    metadata_json: null,
    version: 1,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
  const items = [
    {
      ...base,
      id: "k1",
      title: "Preisstrategie Wettbewerb",
      content: "Der Wettbewerb senkt Preise.",
      is_active: true,
    },
    {
      ...base,
      id: "k2",
      title: "Allgemeine Notiz",
      content: "Wettbewerb wird erwähnt.",
      is_active: true,
    },
    {
      ...base,
      id: "k3",
      title: "Wettbewerb inaktiv",
      content: "Wettbewerb",
      is_active: false,
    },
  ];
  const results = searchKnowledge(items, "Wettbewerb Preisstrategie", {
    limit: 5,
  });
  assert.equal(results.length, 2);
  assert.equal(results[0].id, "k1");
  assert.ok(results[0].score > results[1].score);
  const context = buildKnowledgeContext(results);
  assert.match(context, /\[Quelle 1: Preisstrategie Wettbewerb\]/);
  assert.deepEqual(searchKnowledge(items, "   "), []);
});

test("outcome: Bewertung, Modell-Scores und Memory-Entwurf", () => {
  const outcome = evaluateOutcome({
    mission: {
      id: "m1",
      goal: "Markt analysieren",
      task_type: "analyse",
      cost_mode: "free_only",
      status: "completed",
      created_at: "2026-01-01T10:00:00.000Z",
      updated_at: "2026-01-01T10:05:00.000Z",
    },
    steps: [
      {
        step_order: 1,
        title: "Rahmen",
        action_type: "analyze",
        status: "completed",
        model_slug: "apinex/free/test-model",
        input_json: {},
        output_json: { text: "ok" },
      },
      {
        step_order: 2,
        title: "Ergebnis",
        action_type: "generate_result",
        status: "completed",
        model_slug: "apinex/free/test-model",
        input_json: { depends_on: [1] },
        output_json: { text: "fertig" },
      },
    ],
    evaluations: [],
    usage: [
      {
        cost_eur: 0,
        latency_ms: 800,
        model_slug: "apinex/free/test-model",
        status: "success",
      },
      {
        cost_eur: 0,
        latency_ms: 1200,
        model_slug: "apinex/free/test-model",
        status: "success",
      },
    ],
    userRating: 5,
    nowMs: new Date("2026-01-01T10:05:00.000Z").getTime(),
  });

  assert.equal(outcome.passed_checks, true);
  assert.equal(outcome.completed_steps, 2);
  assert.equal(outcome.failed_steps, 0);
  assert.equal(outcome.success_rate, 1);
  assert.equal(outcome.total_cost_eur, 0);
  assert.equal(outcome.avg_latency_ms, 1000);
  assert.equal(outcome.quality_score, 1);
  assert.equal(outcome.model_scores.length, 1);
  assert.equal(outcome.model_scores[0].reliability, 1);
  assert.equal(outcome.model_scores[0].runs, 2);
  assert.equal(outcome.memory_draft.planTemplateJson.steps[1].depends_on[0], 1);
  assert.ok(outcome.insights.some((line) => line.includes("5/5")));
});

test("outcome: fehlgeschlagene Mission besteht Checks nicht", () => {
  const outcome = evaluateOutcome({
    mission: {
      id: "m2",
      goal: "Kaputte Mission",
      task_type: "general",
      cost_mode: "free_only",
      status: "failed",
      created_at: "2026-01-01T10:00:00.000Z",
      updated_at: "2026-01-01T10:01:00.000Z",
    },
    steps: [
      {
        step_order: 1,
        title: "A",
        action_type: "analyze",
        status: "failed",
        model_slug: "apinex/free/test-model",
        input_json: {},
        error_json: { code: "x", message: "kaputt" },
      },
      {
        step_order: 2,
        title: "B",
        action_type: "generate_result",
        status: "skipped",
        model_slug: null,
        input_json: { depends_on: [1] },
      },
    ],
    usage: [
      {
        cost_eur: 0.01,
        latency_ms: 500,
        model_slug: "apinex/free/test-model",
        status: "error",
      },
    ],
  });
  assert.equal(outcome.passed_checks, false);
  assert.equal(outcome.failed_steps, 1);
  assert.equal(outcome.skipped_steps, 1);
  assert.equal(outcome.total_cost_eur, 0.01);
  assert.equal(outcome.model_scores[0].reliability, 0);
  assert.equal(outcome.quality_score, 0);
});

test("outcome: passed_checks verlangt vollständige Schritte ohne Skip", () => {
  const base = {
    mission: {
      id: "m3",
      goal: "Teilweise",
      task_type: "general",
      cost_mode: "free_only",
      status: "completed",
      created_at: "2026-01-01T10:00:00.000Z",
      updated_at: "2026-01-01T10:01:00.000Z",
    },
    steps: [
      {
        step_order: 1,
        title: "A",
        action_type: "analyze",
        status: "completed",
        model_slug: null,
        input_json: {},
      },
      {
        step_order: 2,
        title: "B",
        action_type: "analyze",
        status: "skipped",
        model_slug: null,
        input_json: {},
      },
    ],
    usage: [],
  };
  const outcome = evaluateOutcome(base);
  assert.equal(outcome.passed_checks, false);
});
