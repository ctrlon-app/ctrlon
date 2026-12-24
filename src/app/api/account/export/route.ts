import { getAdminClient, getAuth } from "@/lib/server/core";
import { isMissingTableError } from "@/lib/server/route-utils";

interface QueryError {
  code?: string | null;
}

async function safeRows<T>(
  query: PromiseLike<{ data: unknown; error: QueryError | null }>,
  label: string
): Promise<T[]> {
  try {
    const result = await query;
    if (result.error) {
      if (!isMissingTableError(result.error)) {
        console.error("ACCOUNT EXPORT ERROR", label, result.error.code ?? "unknown");
      }
      return [];
    }
    return (result.data ?? []) as T[];
  } catch {
    console.error("ACCOUNT EXPORT EXCEPTION", label);
    return [];
  }
}

export async function GET() {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;
  const userId = auth.user.id;

  const [
    profiles,
    missions,
    steps,
    approvals,
    evaluations,
    memories,
    knowledge,
    agents,
    providers,
    usage,
    policies,
    templates,
    organizations,
    memberships,
    notifications,
    auditEvents,
    learningOutcomes,
    learningStrategies,
    learningExperiments,
    learningInsights,
    learningCandidates,
  ] = await Promise.all([
    safeRows(
      auth.supabase.from("profiles").select("*").eq("id", userId),
      "profiles"
    ),
    safeRows(
      auth.supabase.from("missions").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
      "missions"
    ),
    safeRows(
      auth.supabase.from("mission_steps").select("*").eq("user_id", userId).order("created_at", { ascending: true }),
      "mission_steps"
    ),
    safeRows(
      auth.supabase.from("approvals").select("*").eq("user_id", userId),
      "approvals"
    ),
    safeRows(
      auth.supabase.from("mission_evaluations").select("*").eq("user_id", userId),
      "mission_evaluations"
    ),
    safeRows(
      auth.supabase.from("mission_memory").select("*").eq("user_id", userId),
      "mission_memory"
    ),
    safeRows(
      auth.supabase.from("knowledge_items").select("*").eq("user_id", userId),
      "knowledge_items"
    ),
    safeRows(
      auth.supabase.from("agents").select("*").eq("user_id", userId),
      "agents"
    ),
    safeRows(
      auth.supabase
        .from("provider_connections")
        .select("id, provider_key, display_name, base_url, api_key_env, models, billing_mode, privacy_tier, is_enabled, created_at, updated_at")
        .eq("user_id", userId),
      "provider_connections"
    ),
    safeRows(
      auth.supabase.from("usage_costs").select("*").eq("user_id", userId).limit(5000),
      "usage_costs"
    ),
    safeRows(
      auth.supabase.from("policies").select("*").eq("user_id", userId),
      "policies"
    ),
    safeRows(
      auth.supabase.from("mission_templates").select("*").eq("user_id", userId),
      "mission_templates"
    ),
    safeRows(
      auth.supabase.from("organizations").select("id, name, owner_id, created_at").eq("owner_id", userId),
      "organizations"
    ),
    safeRows(
      auth.supabase.from("organization_members").select("organization_id, role, created_at").eq("user_id", userId),
      "organization_members"
    ),
    safeRows(
      auth.supabase.from("notifications").select("*").eq("user_id", userId).limit(500),
      "notifications"
    ),
    safeRows(
      auth.supabase
        .from("audit_events")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1000),
      "audit_events"
    ),
    safeRows(
      auth.supabase
        .from("learning_outcomes")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(2000),
      "learning_outcomes"
    ),
    safeRows(
      auth.supabase
        .from("learning_strategies")
        .select("*")
        .eq("user_id", userId)
        .order("last_seen_at", { ascending: false }),
      "learning_strategies"
    ),
    safeRows(
      auth.supabase
        .from("learning_experiments")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(200),
      "learning_experiments"
    ),
    safeRows(
      auth.supabase
        .from("learning_insights")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(500),
      "learning_insights"
    ),
    safeRows(
      auth.supabase
        .from("learning_candidates")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(200),
      "learning_candidates"
    ),
  ]);

  const admin = getAdminClient();
  if (admin) {
    await admin.from("audit_events").insert({
      user_id: userId,
      actor: "user",
      event_type: "account.exported",
      payload_json: {},
    });
  }

  const exportData = {
    exported_at: new Date().toISOString(),
    user: { id: auth.user.id, email: auth.user.email ?? null },
    data: {
      profile: profiles[0] ?? null,
      missions,
      mission_steps: steps,
      approvals,
      mission_evaluations: evaluations,
      mission_memory: memories,
      knowledge_items: knowledge,
      agents,
      provider_connections: providers,
      usage_costs: usage,
      policies,
      mission_templates: templates,
      organizations,
      organization_memberships: memberships,
      notifications,
      audit_events: auditEvents,
      learning_outcomes: learningOutcomes,
      learning_strategies: learningStrategies,
      learning_experiments: learningExperiments,
      learning_insights: learningInsights,
      learning_candidates: learningCandidates,
    },
  };

  return new Response(JSON.stringify(exportData, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="ctrlon-export-${userId}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
