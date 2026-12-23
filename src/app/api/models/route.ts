import { BUILTIN_AGENTS } from "@/lib/ai/agents";
import { getCostMode, isPaidFallbackAllowed } from "@/lib/ai/pricing";
import { getAuth } from "@/lib/server/core";
import { loadUserAIContext } from "@/lib/server/context";
import { isMissingTableError } from "@/lib/server/route-utils";

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function GET() {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const [context, usageRes] = await Promise.all([
    loadUserAIContext(auth.supabase, auth.user.id),
    auth.supabase
      .from("usage_costs")
      .select("model_slug, cost_eur, latency_ms, status")
      .eq("user_id", auth.user.id)
      .limit(5000),
  ]);

  if (usageRes.error && !isMissingTableError(usageRes.error)) {
    console.error("MODELS USAGE ERROR", usageRes.error.code ?? "unknown");
  }

  const usageByModel = new Map<
    string,
    { calls: number; costEur: number; latencyTotal: number; latencyCount: number; errors: number }
  >();
  for (const row of (usageRes.data ?? []) as Array<{
    model_slug: string;
    cost_eur: number | string | null;
    latency_ms: number | null;
    status: string;
  }>) {
    const agg = usageByModel.get(row.model_slug) ?? {
      calls: 0,
      costEur: 0,
      latencyTotal: 0,
      latencyCount: 0,
      errors: 0,
    };
    agg.calls += 1;
    agg.costEur += toNumber(row.cost_eur);
    if (typeof row.latency_ms === "number" && row.latency_ms > 0) {
      agg.latencyTotal += row.latency_ms;
      agg.latencyCount += 1;
    }
    if (row.status !== "success") agg.errors += 1;
    usageByModel.set(row.model_slug, agg);
  }

  const models = context.catalog
    .map((model) => {
      const usage = usageByModel.get(model.slug);
      return {
        slug: model.slug,
        model_id: model.modelId,
        display_name: model.displayName,
        provider: model.provider,
        is_available: model.isAvailable,
        billing_mode: model.billingMode,
        privacy_tier: model.privacyTier,
        cost_input_per_1m_eur: model.costInputPer1mEur,
        cost_output_per_1m_eur: model.costOutputPer1mEur,
        context_length: model.contextLength,
        quality_score: model.qualityScore,
        strengths: model.strengths,
        usage_calls: usage?.calls ?? 0,
        usage_cost_eur: usage ? Number(usage.costEur.toFixed(6)) : 0,
        avg_latency_ms:
          usage && usage.latencyCount > 0
            ? Math.round(usage.latencyTotal / usage.latencyCount)
            : model.avgLatencyMs,
        errors: usage?.errors ?? 0,
      };
    })
    .sort((a, b) => Number(b.is_available) - Number(a.is_available) || a.slug.localeCompare(b.slug));

  const agents = [
    ...BUILTIN_AGENTS.map((agent) => ({
      key: agent.key,
      name: agent.name,
      role: agent.role,
      description: agent.description,
      capabilities: agent.capabilities,
      preferred_model_slug: agent.preferredModelSlug,
      is_builtin: true,
      is_active: agent.isActive,
    })),
    ...context.agents
      .filter((agent) => !agent.isBuiltin)
      .map((agent) => ({
        key: agent.key,
        name: agent.name,
        role: agent.role,
        description: agent.description,
        capabilities: agent.capabilities,
        preferred_model_slug: agent.preferredModelSlug,
        is_builtin: false,
        is_active: agent.isActive,
      })),
  ];

  return Response.json({
    cost: {
      mode: getCostMode(process.env),
      effective_mode: getCostMode(process.env),
      paid_fallback_allowed: isPaidFallbackAllowed(process.env),
    },
    connected_provider_count: context.connectedProviderCount,
    has_connected_model: context.hasConnectedModel,
    models,
    agents,
  });
}
