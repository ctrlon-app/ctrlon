import { getAuth, jsonError } from "@/lib/server/core";
import { isMissingTableError, MIGRATION_REQUIRED_MESSAGE } from "@/lib/server/route-utils";

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function GET() {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from("usage_costs")
    .select(
      "id, mission_id, provider, model_slug, input_tokens, output_tokens, cost_eur, latency_ms, status, created_at"
    )
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(5000);

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("COSTS LOAD ERROR", error.code ?? "unknown");
    return jsonError("Kostenübersicht konnte nicht geladen werden.", 500);
  }

  const rows = (data ?? []) as Array<{
    mission_id: string | null;
    provider: string;
    model_slug: string;
    input_tokens: number | null;
    output_tokens: number | null;
    cost_eur: number | string | null;
    latency_ms: number | null;
    status: string;
    created_at: string;
  }>;

  let totalCostEur = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let successCount = 0;
  let latencySum = 0;
  let latencyCount = 0;

  const byModelMap = new Map<
    string,
    { model_slug: string; provider: string; calls: number; cost_eur: number; input_tokens: number; output_tokens: number; latency_ms_total: number; latency_count: number; errors: number }
  >();
  const byDayMap = new Map<string, { date: string; calls: number; cost_eur: number }>();
  const byMissionMap = new Map<string, { mission_id: string; calls: number; cost_eur: number }>();

  for (const row of rows) {
    const cost = toNumber(row.cost_eur);
    const inputTokens = Math.max(0, Number(row.input_tokens ?? 0) || 0);
    const outputTokens = Math.max(0, Number(row.output_tokens ?? 0) || 0);
    totalCostEur += cost;
    totalInputTokens += inputTokens;
    totalOutputTokens += outputTokens;
    if (row.status === "success") successCount += 1;
    if (typeof row.latency_ms === "number" && row.latency_ms > 0) {
      latencySum += row.latency_ms;
      latencyCount += 1;
    }

    const modelKey = `${row.provider}::${row.model_slug}`;
    const modelAgg = byModelMap.get(modelKey) ?? {
      model_slug: row.model_slug,
      provider: row.provider,
      calls: 0,
      cost_eur: 0,
      input_tokens: 0,
      output_tokens: 0,
      latency_ms_total: 0,
      latency_count: 0,
      errors: 0,
    };
    modelAgg.calls += 1;
    modelAgg.cost_eur += cost;
    modelAgg.input_tokens += inputTokens;
    modelAgg.output_tokens += outputTokens;
    if (typeof row.latency_ms === "number" && row.latency_ms > 0) {
      modelAgg.latency_ms_total += row.latency_ms;
      modelAgg.latency_count += 1;
    }
    if (row.status !== "success") modelAgg.errors += 1;
    byModelMap.set(modelKey, modelAgg);

    const dateKey = row.created_at.slice(0, 10);
    const dayAgg = byDayMap.get(dateKey) ?? { date: dateKey, calls: 0, cost_eur: 0 };
    dayAgg.calls += 1;
    dayAgg.cost_eur += cost;
    byDayMap.set(dateKey, dayAgg);

    if (row.mission_id) {
      const missionAgg = byMissionMap.get(row.mission_id) ?? {
        mission_id: row.mission_id,
        calls: 0,
        cost_eur: 0,
      };
      missionAgg.calls += 1;
      missionAgg.cost_eur += cost;
      byMissionMap.set(row.mission_id, missionAgg);
    }
  }

  const byModel = Array.from(byModelMap.values())
    .map((agg) => ({
      model_slug: agg.model_slug,
      provider: agg.provider,
      calls: agg.calls,
      cost_eur: Number(agg.cost_eur.toFixed(6)),
      input_tokens: agg.input_tokens,
      output_tokens: agg.output_tokens,
      avg_latency_ms:
        agg.latency_count > 0 ? Math.round(agg.latency_ms_total / agg.latency_count) : null,
      errors: agg.errors,
    }))
    .sort((a, b) => b.calls - a.calls);

  const byDay = Array.from(byDayMap.values())
    .map((agg) => ({
      date: agg.date,
      calls: agg.calls,
      cost_eur: Number(agg.cost_eur.toFixed(6)),
    }))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 30);

  const byMission = Array.from(byMissionMap.values())
    .map((agg) => ({
      mission_id: agg.mission_id,
      calls: agg.calls,
      cost_eur: Number(agg.cost_eur.toFixed(6)),
    }))
    .sort((a, b) => b.cost_eur - a.cost_eur || b.calls - a.calls)
    .slice(0, 10);

  return Response.json({
    totals: {
      calls: rows.length,
      cost_eur: Number(totalCostEur.toFixed(6)),
      input_tokens: totalInputTokens,
      output_tokens: totalOutputTokens,
      success_rate: rows.length > 0 ? successCount / rows.length : null,
      avg_latency_ms: latencyCount > 0 ? Math.round(latencySum / latencyCount) : null,
    },
    by_model: byModel,
    by_day: byDay,
    by_mission: byMission,
  });
}
