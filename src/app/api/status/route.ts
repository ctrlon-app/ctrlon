import { getCostMode, isPaidFallbackAllowed } from "@/lib/ai/pricing";
import { buildProviderRegistry, getConnectedProviderCount } from "@/lib/ai/providers";
import { getAdminClient } from "@/lib/server/core";

const APP_VERSION = "0.1.0";

const MIGRATION_CHECKS: Array<{ key: string; table: string; column: string }> = [
  { key: "waitlist", table: "waitlist", column: "id" },
  { key: "contact_messages", table: "contact_messages", column: "id" },
  { key: "missions", table: "missions", column: "id" },
  { key: "profiles", table: "profiles", column: "id" },
  { key: "agents", table: "agents", column: "id" },
  { key: "knowledge_items", table: "knowledge_items", column: "id" },
  { key: "usage_costs", table: "usage_costs", column: "id" },
  { key: "mission_runs", table: "mission_runs", column: "id" },
  { key: "run_logs", table: "run_logs", column: "id" },
  { key: "capabilities", table: "capabilities", column: "id" },
  { key: "rate_limit_buckets", table: "rate_limit_buckets", column: "bucket_key" },
  { key: "mission_leases", table: "mission_leases", column: "mission_id" },
  { key: "execution_jobs", table: "execution_jobs", column: "id" },
  { key: "mission_templates", table: "mission_templates", column: "id" },
  { key: "notifications", table: "notifications", column: "id" },
  { key: "learning_outcomes", table: "learning_outcomes", column: "id" },
  { key: "learning_strategies", table: "learning_strategies", column: "id" },
  { key: "learning_experiments", table: "learning_experiments", column: "id" },
  { key: "learning_insights", table: "learning_insights", column: "id" },
  { key: "learning_candidates", table: "learning_candidates", column: "id" },
];

export async function GET() {
  const admin = getAdminClient();
  const migrations: Record<string, boolean | null> = {};
  const missing: string[] = [];
  let databaseConnected = false;

  if (admin) {
    const results = await Promise.all(
      MIGRATION_CHECKS.map(async (check) => {
        try {
          const { error } = await admin
            .from(check.table)
            .select(check.column)
            .limit(1);
          if (!error) return { key: check.key, present: true };
          if (error.code === "42P01" || error.code === "PGRST205") {
            return { key: check.key, present: false };
          }
          return { key: check.key, present: false, unexpected: true };
        } catch {
          return { key: check.key, present: false, unexpected: true };
        }
      })
    );
    for (const result of results) {
      migrations[result.key] = result.present;
      if (!result.present) missing.push(result.key);
      if (!("unexpected" in result && result.unexpected)) {
        databaseConnected = true;
      }
    }
  }

  const providers = buildProviderRegistry(process.env, []);
  const connectedProviders = getConnectedProviderCount(providers);
  const operational = databaseConnected && missing.length === 0;

  return Response.json(
    {
      ok: operational,
      status: operational ? "operational" : "degraded",
      timestamp: new Date().toISOString(),
      app_version: APP_VERSION,
      cost: {
        mode: getCostMode(process.env),
        paid_fallback_allowed: isPaidFallbackAllowed(process.env),
      },
      database: {
        connected: databaseConnected,
        migrations,
        missing_migrations: missing,
      },
      providers: {
        total: providers.length,
        connected: connectedProviders,
        items: providers.map((provider) => ({
          key: provider.key,
          display_name: provider.displayName,
          connected: provider.isConnected,
          billing_mode: provider.billingMode,
          privacy_tier: provider.privacyTier,
          model_count: provider.models.length,
        })),
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
