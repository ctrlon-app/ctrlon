import { z } from "zod";
import { COST_MODES } from "@/lib/missions/types";
import { getAdminClient, getMissionAuth, jsonError } from "@/lib/missions/server";
import { resolveEffectiveCostMode } from "@/lib/ai/pricing";
import { generateRecommendation } from "@/lib/optimizer/planner";
import {
  buildMemoryContext,
  selectRelevantMemories,
} from "@/lib/optimizer/memory";
import { loadMemories, loadUserAIContext } from "@/lib/server/context";
import { loadLearningPlanContext } from "@/lib/learning/service";
import {
  checkRateLimit,
  executionRateLimit,
  readJsonBody,
} from "@/lib/server/route-utils";

const recommendSchema = z.object({
  goal: z.string().trim().min(3).max(4000),
  task_type: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional()
    .default("general"),
  cost_mode: z.enum(COST_MODES).optional(),
});

export async function POST(request: Request) {
  const auth = await getMissionAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(executionRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = recommendSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  // Server-Kostenmodus ist verbindliche Obergrenze; Request-Werte können ihn
  // nur verschärfen, nie lockern.
  const costMode = resolveEffectiveCostMode(parsed.data.cost_mode, process.env);

  const [context, memories] = await Promise.all([
    loadUserAIContext(auth.supabase, auth.user.id),
    loadMemories(auth.supabase, auth.user.id),
  ]);

  const admin = getAdminClient();
  const learningPlan = admin
    ? await loadLearningPlanContext({
        admin,
        userId: auth.user.id,
        goal: parsed.data.goal,
        taskType: parsed.data.task_type,
      })
    : null;
  const activeLearning = learningPlan?.active ?? null;

  const relevantMemories = selectRelevantMemories(memories, {
    query: parsed.data.goal,
    taskType: parsed.data.task_type,
    limit: 3,
  });

  const recommendation = generateRecommendation({
    goal: parsed.data.goal,
    taskType: parsed.data.task_type,
    costMode,
    catalog: context.catalog,
    evidence: context.evidence,
    policies: context.policies,
    requireEuOrZeroRetention: context.requireEuOrZeroRetention,
    memoryContext: buildMemoryContext(relevantMemories),
    learningContext: learningPlan?.context ?? undefined,
    planVariant: activeLearning?.plan_variant,
  });

  return Response.json({
    recommendation,
    context: {
      cost_mode: costMode,
      connected_provider_count: context.connectedProviderCount,
      has_connected_model: context.hasConnectedModel,
      memory_ids: relevantMemories.map((item) => item.memory.id),
      learning: {
        plan_variant: recommendation.plan_variant,
        active_candidate_id: activeLearning?.candidate_id ?? null,
        evidence_level: activeLearning?.evidence_level ?? null,
        insight_ids: learningPlan?.insight_ids ?? [],
      },
    },
  });
}
