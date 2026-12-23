import { getAuth } from "@/lib/server/core";
import { isMissingTableError } from "@/lib/server/route-utils";
import { MISSION_STATUSES, type MissionStatus } from "@/lib/missions/types";
import { loadUserAIContext } from "@/lib/server/context";
import { getCostMode, isPaidFallbackAllowed } from "@/lib/ai/pricing";

interface QueryError {
  code?: string;
  message?: string;
}

interface QueryResult<T> {
  data: T | null;
  error: QueryError | null;
}

async function safeQuery<T>(
  query: PromiseLike<QueryResult<T>>,
  label: string,
  warnings: string[]
): Promise<T | null> {
  try {
    const result = await query;
    if (result.error) {
      if (isMissingTableError(result.error)) {
        warnings.push(label);
      } else {
        console.error("DASHBOARD QUERY ERROR", label, result.error.code ?? "unknown");
      }
      return null;
    }
    return result.data;
  } catch {
    console.error("DASHBOARD QUERY EXCEPTION", label);
    return null;
  }
}

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export async function GET() {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const supabase = auth.supabase;
  const userId = auth.user.id;
  const warnings: string[] = [];

  const [
    missions,
    pendingApprovals,
    usageRows,
    knowledgeCount,
    memoryCount,
    agentCount,
    policyCount,
    recentLogs,
    aiContext,
  ] = await Promise.all([
    safeQuery(
      supabase
        .from("missions")
        .select("id, goal, task_type, status, cost_mode, created_at, updated_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(200),
      "missions",
      warnings
    ),
    safeQuery(
      supabase
        .from("approvals")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("status", "pending"),
      "approvals",
      warnings
    ),
    safeQuery(
      supabase
        .from("usage_costs")
        .select("cost_eur, model_slug, status, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(2000),
      "usage_costs",
      warnings
    ),
    safeQuery(
      supabase
        .from("knowledge_items")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("is_active", true),
      "knowledge_items",
      warnings
    ),
    safeQuery(
      supabase
        .from("mission_memory")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("is_active", true),
      "mission_memory",
      warnings
    ),
    safeQuery(
      supabase
        .from("agents")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId),
      "agents",
      warnings
    ),
    safeQuery(
      supabase
        .from("policies")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("is_active", true),
      "policies",
      warnings
    ),
    safeQuery(
      supabase
        .from("run_logs")
        .select("id, mission_id, level, event_type, message, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(10),
      "run_logs",
      warnings
    ),
    loadUserAIContext(supabase, userId),
  ]);

  const missionRows = (missions ?? []) as Array<{
    id: string;
    goal: string;
    task_type: string;
    status: MissionStatus;
    cost_mode: string;
    created_at: string;
    updated_at: string;
  }>;

  const statusCounts: Record<MissionStatus, number> = {
    draft: 0,
    planning: 0,
    awaiting_confirmation: 0,
    running: 0,
    awaiting_approval: 0,
    paused: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  for (const mission of missionRows) {
    if (MISSION_STATUSES.includes(mission.status)) {
      statusCounts[mission.status] += 1;
    }
  }

  const usage = (usageRows ?? []) as Array<{
    cost_eur: number | string;
    model_slug: string | null;
    status: string;
  }>;
  let totalCost = 0;
  const byModel = new Map<string, { runs: number; cost_eur: number }>();
  for (const row of usage) {
    const cost = Math.max(0, toNumber(row.cost_eur));
    totalCost += cost;
    const slug = row.model_slug ?? "unbekannt";
    const entry = byModel.get(slug) ?? { runs: 0, cost_eur: 0 };
    entry.runs += 1;
    entry.cost_eur += cost;
    byModel.set(slug, entry);
  }

  const usageByModel = Array.from(byModel.entries())
    .map(([modelSlug, entry]) => ({
      model_slug: modelSlug,
      runs: entry.runs,
      cost_eur: Math.round(entry.cost_eur * 1_000_000) / 1_000_000,
    }))
    .sort((a, b) => b.runs - a.runs)
    .slice(0, 8);

  const pendingApprovalData = pendingApprovals as { count?: number | null } | null;
  const knowledgeData = knowledgeCount as { count?: number | null } | null;
  const memoryData = memoryCount as { count?: number | null } | null;
  const agentData = agentCount as { count?: number | null } | null;
  const policyData = policyCount as { count?: number | null } | null;

  return Response.json({
    stats: {
      missions_total: missionRows.length,
      missions_by_status: statusCounts,
      pending_approvals: pendingApprovalData?.count ?? 0,
      total_cost_eur: Math.round(totalCost * 1_000_000) / 1_000_000,
      knowledge_count: knowledgeData?.count ?? 0,
      memory_count: memoryData?.count ?? 0,
      custom_agent_count: agentData?.count ?? 0,
      active_policy_count: policyData?.count ?? 0,
    },
    recent_missions: missionRows.slice(0, 5),
    recent_logs: recentLogs ?? [],
    usage_by_model: usageByModel,
    providers: {
      cost_mode: getCostMode(),
      allow_paid_fallback: isPaidFallbackAllowed(),
      connected_provider_count: aiContext.connectedProviderCount,
      has_connected_model: aiContext.hasConnectedModel,
      privacy_requirement_active: aiContext.requireEuOrZeroRetention,
      providers: aiContext.providers.map((provider) => ({
        key: provider.key,
        display_name: provider.displayName,
        is_connected: provider.isConnected,
        billing_mode: provider.billingMode,
        privacy_tier: provider.privacyTier,
        model_count: provider.models.length,
      })),
    },
    migration_warnings: Array.from(new Set(warnings)),
  });
}
