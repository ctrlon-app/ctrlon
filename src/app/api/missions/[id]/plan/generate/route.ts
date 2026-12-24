import { z } from "zod";
import {
  getAdminClient,
  getMissionAuth,
  getMissionForUser,
  jsonError,
  writeAuditEvent,
} from "@/lib/missions/server";
import { missionIdSchema } from "@/lib/missions/schemas";
import { savePlanForMission } from "@/lib/missions/plan-service";
import { generateRecommendation } from "@/lib/optimizer/planner";
import { resolveEffectiveCostMode } from "@/lib/ai/pricing";
import {
  buildMemoryContext,
  selectRelevantMemories,
} from "@/lib/optimizer/memory";
import { loadMemories, loadUserAIContext } from "@/lib/server/context";
import { loadLearningPlanContext } from "@/lib/learning/service";
import {
  checkRateLimit,
  executionRateLimit,
} from "@/lib/server/route-utils";

const bodySchema = z.object({
  save: z.boolean().optional(),
});

const EDITABLE_STATUSES = new Set([
  "draft",
  "planning",
  "awaiting_confirmation",
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getMissionAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(executionRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Missionen sind derzeit nicht verfügbar.", 503);
  }

  const { id } = await params;
  if (!missionIdSchema.safeParse(id).success) {
    return jsonError("Ungültige Mission.", 400);
  }

  let save = true;
  const rawText = await request.text();
  if (rawText.trim().length > 0) {
    let rawBody: unknown;
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      return jsonError("Ungültige Anfrage.", 400);
    }
    const parsed = bodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonError("Ungültige Anfrage.", 400);
    }
    if (parsed.data.save === false) save = false;
  }

  const mission = await getMissionForUser(auth.supabase, id, auth.user.id);
  if (!mission) {
    return jsonError("Mission nicht gefunden.", 404);
  }

  if (!EDITABLE_STATUSES.has(mission.status)) {
    return jsonError(
      "Ein Plan kann nur im Entwurf, in der Planung oder vor der Bestätigung erzeugt werden.",
      409
    );
  }

  const [context, memories, learningPlan] = await Promise.all([
    loadUserAIContext(auth.supabase, auth.user.id),
    loadMemories(auth.supabase, auth.user.id),
    loadLearningPlanContext({
      admin,
      userId: auth.user.id,
      goal: mission.goal,
      taskType: mission.task_type,
    }),
  ]);

  const relevantMemories = selectRelevantMemories(memories, {
    query: mission.goal,
    taskType: mission.task_type,
    limit: 3,
  });
  const memoryContext = buildMemoryContext(relevantMemories);
  const activeLearning = learningPlan.active;

  const recommendation = generateRecommendation({
    goal: mission.goal,
    taskType: mission.task_type,
    costMode: resolveEffectiveCostMode(mission.cost_mode, process.env),
    catalog: context.catalog,
    evidence: context.evidence,
    policies: context.policies,
    requireEuOrZeroRetention: context.requireEuOrZeroRetention,
    memoryContext,
    learningContext: learningPlan.context ?? undefined,
    planVariant: activeLearning?.plan_variant,
  });

  if (!save) {
    return Response.json({ recommendation });
  }

  const result = await savePlanForMission({
    supabase: auth.supabase,
    admin,
    userId: auth.user.id,
    mission,
    steps: recommendation.steps.map((step) => ({
      step_order: step.step_order,
      title: step.title,
      action_type: step.action_type,
      model_slug: step.model_slug,
      estimated_cost_eur: step.estimated_cost_eur,
      requires_document_permission: step.requires_document_permission,
      input_json: {
        ...step.input_json,
        agent_key: step.agent_key,
        rationale: step.rationale,
        requires_approval_hint: step.requires_approval,
        ...(activeLearning
          ? { learning_candidate_id: activeLearning.candidate_id }
          : {}),
      },
    })),
  });

  if (!result.ok) {
    return jsonError(result.error, result.status, { extra: result.extra });
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    missionId: mission.id,
    actor: "optimizer",
    eventType: "optimizer.plan_generated",
    payload: {
      plan_version: result.planVersion,
      detected_intent: recommendation.detected_intent,
      step_count: recommendation.steps.length,
      estimated_cost_eur: recommendation.estimated_cost_eur,
      requires_approval: recommendation.requires_approval,
      notes: recommendation.notes,
      memory_ids: relevantMemories.map((item) => item.memory.id),
      plan_variant: recommendation.plan_variant,
      learning_candidate_id: activeLearning?.candidate_id ?? null,
      learning_insight_ids: learningPlan.insight_ids,
    },
  });

  return Response.json(
    {
      recommendation,
      mission: result.mission,
      steps: result.steps,
      learning: {
        plan_variant: recommendation.plan_variant,
        active_candidate_id: activeLearning?.candidate_id ?? null,
        evidence_level: activeLearning?.evidence_level ?? null,
        insight_ids: learningPlan.insight_ids,
      },
    },
    { status: 201 }
  );
}
