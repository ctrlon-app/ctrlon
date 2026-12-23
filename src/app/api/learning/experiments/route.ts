import { z } from "zod";
import { resolveEffectiveCostMode } from "@/lib/ai/pricing";
import { getAdminClient, getAuth, jsonError } from "@/lib/server/core";
import { loadAutonomyLevel } from "@/lib/missions/server";
import { loadUserAIContext } from "@/lib/server/context";
import {
  checkRateLimit,
  mutationRateLimit,
  readJsonBody,
} from "@/lib/server/route-utils";
import { runAndStoreBenchmarkExperiment } from "@/lib/learning/service";
import { PLAN_VARIANTS } from "@/lib/learning/types";

const experimentSchema = z.object({
  task_class: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/),
  complexity: z.enum(["low", "medium", "high"]),
  intent: z.enum(["research", "analysis", "text", "automation", "general"]),
  candidate_variant: z.enum(PLAN_VARIANTS),
  baseline_variant: z.enum(PLAN_VARIANTS).optional().default("balanced"),
});

export async function POST(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Learning Engine ist derzeit nicht verfügbar.", 503);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = experimentSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe die Experiment-Eingaben.", 400);
  }

  const [context, autonomyLevel] = await Promise.all([
    loadUserAIContext(auth.supabase, auth.user.id),
    loadAutonomyLevel(auth.supabase, auth.user.id),
  ]);

  // Lauf ist vollständig offline und deterministisch: keine Provider-Aufrufe,
  // keine externen Aktionen, keine kostenpflichtigen Dienste.
  const costMode = resolveEffectiveCostMode(undefined, process.env);
  const result = await runAndStoreBenchmarkExperiment({
    admin,
    userId: auth.user.id,
    group: {
      task_class: parsed.data.task_class,
      complexity: parsed.data.complexity,
      intent: parsed.data.intent,
    },
    candidateVariant: parsed.data.candidate_variant,
    baselineVariant: parsed.data.baseline_variant,
    autonomyLevel,
    costMode,
    catalog: context.catalog,
    evidence: context.evidence,
    policies: context.policies,
    requireEuOrZeroRetention: context.requireEuOrZeroRetention,
  });

  if (!result.ok) {
    const status =
      result.error?.includes("Migration") === true
        ? 503
        : result.error?.includes("unterscheiden") === true
          ? 400
          : 500;
    return jsonError(result.error ?? "Experiment fehlgeschlagen.", status);
  }

  return Response.json(
    {
      experiment: result.experiment,
      candidate: result.candidate,
      insight: result.insight,
      decision: result.decision,
      result: result.result,
      safety: {
        kind: "synthetic_benchmark",
        origin: "synthetic_benchmark",
        evidence_level: "simulated",
        no_external_actions: true,
        included_in_product_metrics: false,
        cost_mode: costMode,
        note: "Deterministischer Offline-Benchmark mit synthetischen Testfällen; keine externen Aufrufe, keine produktiven Kennzahlen.",
      },
    },
    { status: 201 }
  );
}
