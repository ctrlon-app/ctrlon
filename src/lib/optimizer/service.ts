import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppSupabaseClient } from "@/lib/server/core";
import { writeAuditEvent } from "@/lib/server/core";
import { isMissingTableError } from "@/lib/server/route-utils";
import type {
  MissionEvaluationRow,
  MissionRow,
  MissionStepRow,
} from "@/lib/missions/rows";
import {
  evaluateOutcome,
  type OutcomeSummary,
  type OutcomeUsageLike,
} from "./outcome";
import {
  recordLearningOutcome,
  type LearningOutcomeLedgerInfo,
  type MissionMonitoringResult,
} from "@/lib/learning/service";

export interface MemoryRowLike {
  id: string;
  title: string;
  version: number;
  source_mission_ids: string[] | null;
  is_active: boolean;
}

export interface EvaluationServiceSuccess {
  ok: true;
  evaluation: MissionEvaluationRow;
  outcome: OutcomeSummary;
  memory: { id: string; action: "created" | "versioned" | "updated" } | null;
  evidenceUpdated: number;
  learning: LearningOutcomeLedgerInfo | null;
  learningMonitoring: MissionMonitoringResult | null;
}

export interface EvaluationServiceFailure {
  ok: false;
  status: number;
  error: string;
}

export type EvaluationServiceResult =
  | EvaluationServiceSuccess
  | EvaluationServiceFailure;

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function deriveUsageFromSteps(steps: MissionStepRow[]): OutcomeUsageLike[] {
  return steps
    .filter((step) => Boolean(step.model_slug))
    .map((step) => {
      const output = step.output_json ?? {};
      const latency = output.latency_ms;
      return {
        cost_eur: toNumber(output.cost_eur) ?? 0,
        latency_ms:
          typeof latency === "number" && latency >= 0 ? latency : null,
        model_slug: step.model_slug,
        status: step.status === "completed" ? "success" : "error",
      };
    });
}

async function updateCapabilityEvidence(input: {
  supabase: AppSupabaseClient;
  admin: SupabaseClient;
  outcome: OutcomeSummary;
}): Promise<number> {
  const { supabase, admin, outcome } = input;
  let updated = 0;

  for (const score of outcome.model_scores) {
    if (score.runs <= 0) continue;

    const { data: capability, error: capabilityError } = await supabase
      .from("capabilities")
      .select("id")
      .eq("slug", score.modelSlug)
      .maybeSingle();

    if (capabilityError) {
      if (!isMissingTableError(capabilityError)) {
        console.error(
          "CAPABILITY LOOKUP ERROR",
          capabilityError.code ?? "unknown"
        );
      }
      continue;
    }
    const capabilityId = (capability as { id?: string } | null)?.id;
    if (!capabilityId) continue;

    const { data: existing, error: existingError } = await admin
      .from("capability_evidence")
      .select(
        "id, verified_runs, quality_score, reliability_score, avg_latency_ms, avg_cost_eur"
      )
      .eq("capability_id", capabilityId)
      .eq("task_type", score.taskType)
      .eq("source", "verified_run")
      .maybeSingle();

    if (existingError) {
      if (!isMissingTableError(existingError)) {
        console.error(
          "CAPABILITY EVIDENCE LOAD ERROR",
          existingError.code ?? "unknown"
        );
      }
      continue;
    }

    if (existing) {
      const row = existing as {
        id: string;
        verified_runs: number;
        quality_score: number | string | null;
        reliability_score: number | string | null;
        avg_latency_ms: number | null;
        avg_cost_eur: number | string | null;
      };
      const previousRuns = Math.max(0, Number(row.verified_runs) || 0);
      const totalRuns = previousRuns + score.runs;
      const previousQuality = toNumber(row.quality_score) ?? score.quality;
      const previousReliability =
        toNumber(row.reliability_score) ?? score.reliability;
      const previousLatency = row.avg_latency_ms ?? score.avgLatencyMs;
      const previousCost = toNumber(row.avg_cost_eur) ?? score.avgCostEur;

      const quality = round(
        (previousQuality * previousRuns + score.quality * score.runs) / totalRuns,
        4
      );
      const reliability = round(
        (previousReliability * previousRuns + score.reliability * score.runs) /
          totalRuns,
        4
      );
      const avgLatency = Math.round(
        (previousLatency * previousRuns + score.avgLatencyMs * score.runs) /
          totalRuns
      );
      const avgCost = round(
        (previousCost * previousRuns + score.avgCostEur * score.runs) / totalRuns,
        6
      );

      const { error: updateError } = await admin
        .from("capability_evidence")
        .update({
          verified_runs: totalRuns,
          quality_score: quality,
          reliability_score: reliability,
          avg_latency_ms: avgLatency,
          avg_cost_eur: avgCost,
        })
        .eq("id", row.id);

      if (updateError) {
        if (!isMissingTableError(updateError)) {
          console.error(
            "CAPABILITY EVIDENCE UPDATE ERROR",
            updateError.code ?? "unknown"
          );
        }
      } else {
        updated += 1;
      }
    } else {
      const { error: insertError } = await admin
        .from("capability_evidence")
        .insert({
          capability_id: capabilityId,
          task_type: score.taskType,
          source: "verified_run",
          verified_runs: score.runs,
          quality_score: round(score.quality, 4),
          reliability_score: round(score.reliability, 4),
          avg_latency_ms: score.avgLatencyMs,
          avg_cost_eur: score.avgCostEur,
        });

      if (insertError) {
        if (!isMissingTableError(insertError)) {
          console.error(
            "CAPABILITY EVIDENCE INSERT ERROR",
            insertError.code ?? "unknown"
          );
        }
      } else {
        updated += 1;
      }
    }
  }

  return updated;
}

async function updateMissionMemory(input: {
  supabase: AppSupabaseClient;
  userId: string;
  mission: MissionRow;
  outcome: OutcomeSummary;
}): Promise<{ id: string; action: "created" | "versioned" | "updated" } | null> {
  const { supabase, userId, mission, outcome } = input;
  if (!outcome.passed_checks) return null;

  const draft = outcome.memory_draft;

  const { data: memories, error } = await supabase
    .from("mission_memory")
    .select("id, title, version, source_mission_ids, is_active")
    .eq("user_id", userId)
    .eq("task_type", mission.task_type)
    .order("version", { ascending: false });

  if (error) {
    if (!isMissingTableError(error)) {
      console.error("MEMORY LOAD ERROR", error.code ?? "unknown");
    }
    return null;
  }

  const rows = (memories ?? []) as MemoryRowLike[];
  const maxVersion = rows.reduce(
    (max, row) => Math.max(max, Number(row.version) || 0),
    0
  );

  const sameSource = rows.find(
    (row) =>
      row.is_active &&
      Array.isArray(row.source_mission_ids) &&
      row.source_mission_ids.includes(mission.id)
  );

  if (sameSource) {
    const { error: updateError } = await supabase
      .from("mission_memory")
      .update({
        title: draft.title,
        plan_template_json: draft.planTemplateJson,
        preferences_json: draft.preferencesJson,
        confidence: draft.confidence,
      })
      .eq("id", sameSource.id)
      .eq("user_id", userId);

    if (updateError) {
      console.error("MEMORY UPDATE ERROR", updateError.code ?? "unknown");
      return null;
    }
    return { id: sameSource.id, action: "updated" };
  }

  const base = rows.find((row) => row.is_active && row.title === draft.title);
  const sourceIds = Array.from(
    new Set([...(base?.source_mission_ids ?? []), mission.id])
  );
  const newVersion = maxVersion + 1;

  const { data: inserted, error: insertError } = await supabase
    .from("mission_memory")
    .insert({
      user_id: userId,
      task_type: mission.task_type,
      title: draft.title,
      version: newVersion,
      plan_template_json: draft.planTemplateJson,
      preferences_json: draft.preferencesJson,
      confidence: draft.confidence,
      source_mission_ids: sourceIds,
      is_active: true,
    })
    .select("id")
    .single();

  if (insertError || !inserted) {
    console.error("MEMORY INSERT ERROR", insertError?.code ?? "unknown");
    return null;
  }

  const newId = (inserted as { id: string }).id;

  if (base) {
    const { error: supersedeError } = await supabase
      .from("mission_memory")
      .update({ is_active: false, superseded_by: newId })
      .eq("id", base.id)
      .eq("user_id", userId);

    if (supersedeError) {
      console.error("MEMORY SUPERSEDE ERROR", supersedeError.code ?? "unknown");
    }
    return { id: newId, action: "versioned" };
  }

  return { id: newId, action: "created" };
}

/**
 * Bewertet eine Mission anhand tatsächlicher Schritte, Kosten und Nutzerfeedback,
 * speichert die Auswertung, aktualisiert Capability-Evidence und Mission Memory.
 */
export async function evaluateAndRecordOutcome(input: {
  supabase: AppSupabaseClient;
  admin: SupabaseClient;
  userId: string;
  missionId: string;
  userRating?: number | null;
  correctionNotes?: string | null;
}): Promise<EvaluationServiceResult> {
  const { supabase, admin, userId, missionId } = input;

  const { data: missionData, error: missionError } = await supabase
    .from("missions")
    .select("*")
    .eq("id", missionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (missionError) {
    console.error("EVALUATION MISSION LOAD ERROR", missionError.code ?? "unknown");
    return { ok: false, status: 500, error: "Mission konnte nicht geladen werden." };
  }
  const mission = (missionData as MissionRow | null) ?? null;
  if (!mission) {
    return { ok: false, status: 404, error: "Mission nicht gefunden." };
  }

  const { data: stepsData, error: stepsError } = await supabase
    .from("mission_steps")
    .select("*")
    .eq("mission_id", mission.id)
    .eq("user_id", userId)
    .eq("plan_version", mission.active_plan_version)
    .order("step_order", { ascending: true });

  if (stepsError) {
    console.error("EVALUATION STEPS LOAD ERROR", stepsError.code ?? "unknown");
    return { ok: false, status: 500, error: "Schritte konnten nicht geladen werden." };
  }
  const steps = (stepsData ?? []) as MissionStepRow[];

  const { data: evaluationsData, error: evaluationsError } = await supabase
    .from("mission_evaluations")
    .select("passed_checks, criteria_json, user_rating, correction_notes")
    .eq("mission_id", mission.id)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(5);

  if (evaluationsError && !isMissingTableError(evaluationsError)) {
    console.error("EVALUATION LOAD ERROR", evaluationsError.code ?? "unknown");
  }

  const { data: usageData, error: usageError } = await supabase
    .from("usage_costs")
    .select("model_slug, cost_eur, latency_ms, status")
    .eq("mission_id", mission.id)
    .eq("user_id", userId);

  if (usageError && !isMissingTableError(usageError)) {
    console.error("USAGE LOAD ERROR", usageError.code ?? "unknown");
  }

  const usageRows = ((usageData ?? []) as Array<{
    model_slug: string | null;
    cost_eur: number | string;
    latency_ms: number | null;
    status: string;
  }>).map<OutcomeUsageLike>((row) => ({
    cost_eur: row.cost_eur,
    latency_ms: row.latency_ms,
    model_slug: row.model_slug,
    status: row.status,
  }));

  const usage =
    usageRows.length > 0 ? usageRows : deriveUsageFromSteps(steps);

  const outcome = evaluateOutcome({
    mission,
    steps,
    evaluations: (evaluationsData ?? []) as Array<{
      passed_checks: boolean;
      criteria_json: Record<string, unknown> | null;
      user_rating: number | null;
      correction_notes: string | null;
    }>,
    usage,
    userRating: input.userRating ?? null,
    correctionNotes: input.correctionNotes ?? null,
  });

  const { data: evaluationData, error: insertEvaluationError } = await supabase
    .from("mission_evaluations")
    .insert({
      user_id: userId,
      mission_id: mission.id,
      passed_checks: outcome.passed_checks,
      criteria_json: {
        ...outcome.criteria,
        insights: outcome.insights,
        success_rate: outcome.success_rate,
        completed_steps: outcome.completed_steps,
        failed_steps: outcome.failed_steps,
        skipped_steps: outcome.skipped_steps,
        total_steps: outcome.total_steps,
        total_cost_eur: outcome.total_cost_eur,
        total_duration_ms: outcome.total_duration_ms,
        avg_latency_ms: outcome.avg_latency_ms,
        quality_score: outcome.quality_score,
        model_scores: outcome.model_scores,
      },
      user_rating: input.userRating ?? null,
      correction_notes: input.correctionNotes ?? null,
    })
    .select("*")
    .single();

  if (insertEvaluationError || !evaluationData) {
    console.error(
      "EVALUATION INSERT ERROR",
      insertEvaluationError?.code ?? "unknown"
    );
    return {
      ok: false,
      status: 500,
      error: "Auswertung konnte nicht gespeichert werden.",
    };
  }

  const evidenceUpdated = await updateCapabilityEvidence({
    supabase,
    admin,
    outcome,
  });

  const memory = await updateMissionMemory({
    supabase,
    userId,
    mission,
    outcome,
  });

  const evaluationId = (evaluationData as MissionEvaluationRow).id;

  const learningResult = await recordLearningOutcome({
    admin,
    userId,
    missionId: mission.id,
    evaluationId,
    eventKey: `ledger:${mission.id}:eval:${evaluationId}`,
    userRating: input.userRating ?? null,
    correctionNotes: input.correctionNotes ?? null,
    source:
      input.userRating !== undefined || input.correctionNotes !== undefined
        ? "manual"
        : "automatic",
  });

  if (!learningResult.ok) {
    console.error(
      "LEARNING LEDGER RECORD ERROR",
      learningResult.error ?? "unknown"
    );
  }

  await writeAuditEvent(admin, {
    userId,
    missionId: mission.id,
    actor: input.userRating !== undefined ? "user" : "system",
    eventType: "mission.evaluated",
    payload: {
      evaluation_id: evaluationId,
      passed_checks: outcome.passed_checks,
      quality_score: outcome.quality_score,
      user_rating: input.userRating ?? null,
      memory_id: memory?.id ?? null,
      memory_action: memory?.action ?? null,
      evidence_updated: evidenceUpdated,
      learning_outcome_id: learningResult.ledger?.outcome_id ?? null,
      learning_revision: learningResult.ledger?.revision ?? null,
      learning_strategy_key: learningResult.ledger?.strategy_key ?? null,
      learning_created: learningResult.created,
    },
  });

  return {
    ok: true,
    evaluation: evaluationData as MissionEvaluationRow,
    outcome,
    memory,
    evidenceUpdated,
    learning: learningResult.ledger,
    learningMonitoring: learningResult.monitoring,
  };
}
