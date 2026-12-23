export interface OutcomeStepLike {
  step_order: number;
  title: string;
  action_type: string;
  status: string;
  model_slug?: string | null;
  output_json?: Record<string, unknown> | null;
  error_json?: Record<string, unknown> | null;
  input_json?: Record<string, unknown> | null;
}

export interface OutcomeUsageLike {
  cost_eur: number | string;
  latency_ms: number | null;
  model_slug: string | null;
  status: string;
}

export interface OutcomeEvaluationLike {
  passed_checks: boolean;
  criteria_json: Record<string, unknown> | null;
  user_rating: number | null;
  correction_notes: string | null;
}

export interface OutcomeInput {
  mission: {
    id: string;
    goal: string;
    task_type: string;
    cost_mode: string;
    status: string;
    created_at: string;
    updated_at: string;
  };
  steps: OutcomeStepLike[];
  evaluations?: OutcomeEvaluationLike[];
  usage?: OutcomeUsageLike[];
  userRating?: number | null;
  correctionNotes?: string | null;
  nowMs?: number;
}

export interface ModelOutcomeScore {
  modelSlug: string;
  taskType: string;
  quality: number;
  reliability: number;
  runs: number;
  avgCostEur: number;
  avgLatencyMs: number;
  successes: number;
  failures: number;
}

export interface OutcomeSummary {
  passed_checks: boolean;
  quality_score: number;
  success_rate: number;
  completed_steps: number;
  failed_steps: number;
  skipped_steps: number;
  total_steps: number;
  total_cost_eur: number;
  total_duration_ms: number;
  avg_latency_ms: number;
  criteria: {
    mission_status: string;
    step_completion: number;
    cost_eur: number;
    duration_ms: number;
    user_rating: number | null;
    corrections: number;
    model_slugs: string[];
  };
  insights: string[];
  model_scores: ModelOutcomeScore[];
  memory_draft: {
    title: string;
    taskType: string;
    planTemplateJson: {
      steps: Array<{
        step_order: number;
        title: string;
        action_type: string;
        depends_on: number[];
      }>;
    };
    preferencesJson: Record<string, unknown>;
    confidence: number;
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function parseDependsOn(inputJson: Record<string, unknown> | null | undefined): number[] {
  if (!inputJson || !Array.isArray(inputJson.depends_on)) return [];
  return inputJson.depends_on.filter(
    (item): item is number => typeof item === "number" && Number.isInteger(item) && item >= 1
  );
}

export function evaluateOutcome(input: OutcomeInput): OutcomeSummary {
  const steps = [...input.steps].sort((a, b) => a.step_order - b.step_order);
  const totalSteps = steps.length;
  const completed = steps.filter((step) => step.status === "completed").length;
  const failed = steps.filter((step) => step.status === "failed").length;
  const skipped = steps.filter((step) => step.status === "skipped" || step.status === "cancelled").length;

  const usage = input.usage ?? [];
  const totalCost = usage.reduce((sum, item) => {
    const value = Number(item.cost_eur);
    return sum + (Number.isFinite(value) && value > 0 ? value : 0);
  }, 0);

  const createdAt = new Date(input.mission.created_at).getTime();
  const updatedAt = new Date(input.mission.updated_at).getTime();
  const now = input.nowMs ?? Date.now();
  const endMs = Number.isFinite(updatedAt) ? updatedAt : now;
  const totalDuration = Number.isFinite(createdAt) ? Math.max(0, endMs - createdAt) : 0;

  const latencies = usage
    .map((item) => item.latency_ms)
    .filter((value): value is number => typeof value === "number" && value >= 0);
  const avgLatency =
    latencies.length > 0
      ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length)
      : 0;

  const latestEvaluation = (input.evaluations ?? [])[0];
  const userRating =
    typeof input.userRating === "number"
      ? input.userRating
      : latestEvaluation?.user_rating ?? null;
  const correctionNotes =
    input.correctionNotes ?? latestEvaluation?.correction_notes ?? null;
  const corrections =
    typeof correctionNotes === "string" && correctionNotes.trim().length > 0 ? 1 : 0;

  const successRate =
    totalSteps > 0 ? clamp01(completed / totalSteps) : input.mission.status === "completed" ? 1 : 0;
  const passedChecks =
    input.mission.status === "completed" &&
    failed === 0 &&
    skipped === 0 &&
    totalSteps > 0 &&
    completed === totalSteps;

  const ratingComponent =
    typeof userRating === "number" && userRating >= 1 && userRating <= 5
      ? clamp01((userRating - 1) / 4)
      : null;

  const qualityScore = clamp01(
    ratingComponent !== null
      ? ratingComponent * 0.55 + successRate * 0.45 - corrections * 0.05
      : successRate * (1 - Math.min(skipped, totalSteps) / Math.max(totalSteps, 1) * 0.2)
  );

  // Modellbewertung aus tatsächlichen Läufen
  const modelMap = new Map<
    string,
    { runs: number; successes: number; failures: number; cost: number; latency: number; latencyCount: number }
  >();

  for (const item of usage) {
    if (!item.model_slug) continue;
    const entry = modelMap.get(item.model_slug) ?? {
      runs: 0,
      successes: 0,
      failures: 0,
      cost: 0,
      latency: 0,
      latencyCount: 0,
    };
    entry.runs += 1;
    if (item.status === "success") entry.successes += 1;
    else entry.failures += 1;
    const cost = Number(item.cost_eur);
    if (Number.isFinite(cost) && cost > 0) entry.cost += cost;
    if (typeof item.latency_ms === "number" && item.latency_ms >= 0) {
      entry.latency += item.latency_ms;
      entry.latencyCount += 1;
    }
    modelMap.set(item.model_slug, entry);
  }

  // Fallback: Schritte mit Modell aber ohne Usage-Eintrag
  for (const step of steps) {
    if (!step.model_slug) continue;
    if (modelMap.has(step.model_slug)) continue;
    modelMap.set(step.model_slug, {
      runs: 1,
      successes: step.status === "completed" ? 1 : 0,
      failures: step.status === "failed" ? 1 : 0,
      cost: 0,
      latency: 0,
      latencyCount: 0,
    });
  }

  const modelScores: ModelOutcomeScore[] = Array.from(modelMap.entries()).map(
    ([modelSlug, entry]) => ({
      modelSlug,
      taskType: input.mission.task_type,
      quality: clamp01(qualityScore),
      reliability: clamp01(entry.runs > 0 ? entry.successes / entry.runs : 0),
      runs: entry.runs,
      avgCostEur: entry.runs > 0 ? Math.round((entry.cost / entry.runs) * 1_000_000) / 1_000_000 : 0,
      avgLatencyMs: entry.latencyCount > 0 ? Math.round(entry.latency / entry.latencyCount) : 0,
      successes: entry.successes,
      failures: entry.failures,
    })
  );

  const insights: string[] = [];
  if (passedChecks) {
    insights.push("Alle geplanten Schritte wurden erfolgreich abgeschlossen.");
  }
  if (failed > 0) {
    insights.push(`${failed} Schritt${failed === 1 ? "" : "e"} fehlgeschlagen – Fehlerdetails prüfen.`);
  }
  if (skipped > 0) {
    insights.push(`${skipped} Schritt${skipped === 1 ? "" : "e"} übersprungen oder abgebrochen.`);
  }
  if (totalCost > 0) {
    insights.push(`Gesamtkosten: ${totalCost.toFixed(4).replace(".", ",")} €.`);
  } else {
    insights.push("Keine Modellkosten angefallen (kostenfreie Ausführung).");
  }
  if (avgLatency > 0) {
    insights.push(`Durchschnittliche Modell-Latenz: ${avgLatency} ms.`);
  }
  if (typeof userRating === "number") {
    insights.push(`Nutzerbewertung: ${userRating}/5.`);
  }
  if (correctionNotes) {
    insights.push("Korrekturhinweise wurden für Mission Memory erfasst.");
  }

  const title =
    input.mission.goal.trim().length > 120
      ? `${input.mission.goal.trim().slice(0, 117)}…`
      : input.mission.goal.trim();

  return {
    passed_checks: passedChecks,
    quality_score: Math.round(qualityScore * 10000) / 10000,
    success_rate: Math.round(successRate * 10000) / 10000,
    completed_steps: completed,
    failed_steps: failed,
    skipped_steps: skipped,
    total_steps: totalSteps,
    total_cost_eur: Math.round(totalCost * 1_000_000) / 1_000_000,
    total_duration_ms: totalDuration,
    avg_latency_ms: avgLatency,
    criteria: {
      mission_status: input.mission.status,
      step_completion: totalSteps > 0 ? Math.round((completed / totalSteps) * 100) / 100 : 0,
      cost_eur: Math.round(totalCost * 1_000_000) / 1_000_000,
      duration_ms: totalDuration,
      user_rating: typeof userRating === "number" ? userRating : null,
      corrections,
      model_slugs: Array.from(
        new Set(steps.map((step) => step.model_slug).filter((slug): slug is string => Boolean(slug)))
      ),
    },
    insights,
    model_scores: modelScores,
    memory_draft: {
      title: title.length > 0 ? title : "Unbenannte Mission",
      taskType: input.mission.task_type,
      planTemplateJson: {
        steps: steps.map((step) => ({
          step_order: step.step_order,
          title: step.title,
          action_type: step.action_type,
          depends_on: parseDependsOn(step.input_json),
        })),
      },
      preferencesJson: {
        cost_mode: input.mission.cost_mode,
        successful: passedChecks,
        quality_score: Math.round(qualityScore * 10000) / 10000,
        source_mission_id: input.mission.id,
        learned_at: new Date(now).toISOString(),
      },
      confidence: clamp01(0.3 + (passedChecks ? 0.35 : 0.1) + qualityScore * 0.25),
    },
  };
}
