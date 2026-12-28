import { buildProviderRegistry, getConnectedProviderCount } from "@/lib/ai/providers";
import { flattenCatalog, mergeCatalogWithCapabilities } from "@/lib/ai/catalog";
import { mergeAgents } from "@/lib/ai/agents";
import type {
  AgentDefinition,
  AgentRow,
  CapabilityRow,
  CustomProviderRow,
  ModelEvidence,
  ModelInfo,
  ProviderConfig,
} from "@/lib/ai/types";
import type { PolicyRule } from "@/lib/missions/types";
import { loadActivePolicies } from "@/lib/missions/server";
import type { KnowledgeItem } from "@/lib/optimizer/knowledge";
import type { MemoryLike } from "@/lib/optimizer/memory";
import type { AppSupabaseClient } from "./core";

export interface UserAIContext {
  providers: ProviderConfig[];
  catalog: ModelInfo[];
  evidence: ModelEvidence[];
  agents: AgentDefinition[];
  policies: PolicyRule[];
  requireEuOrZeroRetention: boolean;
  hasConnectedModel: boolean;
  connectedProviderCount: number;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export async function loadProviderConnections(
  supabase: AppSupabaseClient,
  userId: string
): Promise<CustomProviderRow[]> {
  const { data, error } = await supabase
    .from("provider_connections")
    .select("provider_key, display_name, base_url, api_key_env, secret_id, models, is_enabled, billing_mode, privacy_tier")
    .eq("user_id", userId);

  if (error) {
    // Tabelle existiert erst nach angewendeter Migration; dann nur Env-Provider nutzen.
    if (error.code !== "42P01" && error.code !== "PGRST205") {
      console.error("PROVIDER CONNECTIONS LOAD ERROR", error.code ?? "unknown");
    }
    return [];
  }

  return (data ?? []) as CustomProviderRow[];
}

export async function loadCapabilities(
  supabase: AppSupabaseClient
): Promise<CapabilityRow[]> {
  const { data, error } = await supabase
    .from("capabilities")
    .select("id, slug, provider, display_name, cost_input_per_1m, cost_output_per_1m, privacy_tier, context_length, is_available, supports_json")
    .eq("is_available", true);

  if (error) {
    if (error.code !== "42P01" && error.code !== "PGRST205") {
      console.error("CAPABILITIES LOAD ERROR", error.code ?? "unknown");
    }
    return [];
  }

  return (data ?? []) as CapabilityRow[];
}

export async function loadEvidence(
  supabase: AppSupabaseClient
): Promise<ModelEvidence[]> {
  const { data, error } = await supabase
    .from("capability_evidence")
    .select(
      "task_type, source, verified_runs, quality_score, reliability_score, avg_latency_ms, avg_cost_eur, capabilities(slug)"
    );

  if (error) {
    if (error.code !== "42P01" && error.code !== "PGRST205") {
      console.error("CAPABILITY EVIDENCE LOAD ERROR", error.code ?? "unknown");
    }
    return [];
  }

  const rows = (data ?? []) as Array<{
    task_type: string;
    source: string;
    verified_runs: number | null;
    quality_score: number | string | null;
    reliability_score: number | string | null;
    avg_latency_ms: number | null;
    avg_cost_eur: number | string | null;
    capabilities: { slug?: string } | { slug?: string }[] | null;
  }>;

  const evidence: ModelEvidence[] = [];
  for (const row of rows) {
    const capability = Array.isArray(row.capabilities)
      ? row.capabilities[0]
      : row.capabilities;
    const slug = capability?.slug;
    if (!slug) continue;
    evidence.push({
      modelSlug: slug,
      taskType: row.task_type,
      qualityScore: toNumber(row.quality_score),
      reliabilityScore: toNumber(row.reliability_score),
      avgCostEur: toNumber(row.avg_cost_eur),
      avgLatencyMs: row.avg_latency_ms,
      verifiedRuns: row.verified_runs ?? 0,
      source: row.source,
    });
  }
  return evidence;
}

export async function loadUserAgents(
  supabase: AppSupabaseClient,
  userId: string
): Promise<AgentDefinition[]> {
  const { data, error } = await supabase
    .from("agents")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  if (error) {
    if (error.code !== "42P01" && error.code !== "PGRST205") {
      console.error("AGENTS LOAD ERROR", error.code ?? "unknown");
    }
    return mergeAgents([]);
  }

  return mergeAgents((data ?? []) as AgentRow[]);
}

export async function loadKnowledgeItems(
  supabase: AppSupabaseClient,
  userId: string,
  limit: number = 200
): Promise<KnowledgeItem[]> {
  const { data, error } = await supabase
    .from("knowledge_items")
    .select("*")
    .eq("user_id", userId)
    .eq("is_active", true)
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (error) {
    if (error.code !== "42P01" && error.code !== "PGRST205") {
      console.error("KNOWLEDGE LOAD ERROR", error.code ?? "unknown");
    }
    return [];
  }

  return (data ?? []) as KnowledgeItem[];
}

export async function loadMemories(
  supabase: AppSupabaseClient,
  userId: string,
  limit: number = 100
): Promise<MemoryLike[]> {
  const { data, error } = await supabase
    .from("mission_memory")
    .select("*")
    .eq("user_id", userId)
    .eq("is_active", true)
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (error) {
    if (error.code !== "42P01" && error.code !== "PGRST205") {
      console.error("MEMORY LOAD ERROR", error.code ?? "unknown");
    }
    return [];
  }

  return (data ?? []) as MemoryLike[];
}

export async function loadUserAIContext(
  supabase: AppSupabaseClient,
  userId: string
): Promise<UserAIContext> {
  const [customProviders, capabilities, evidence, agents, policies] = await Promise.all([
    loadProviderConnections(supabase, userId),
    loadCapabilities(supabase),
    loadEvidence(supabase),
    loadUserAgents(supabase, userId),
    loadActivePolicies(supabase, userId),
  ]);

  // Provider-Registry aus Umgebung und nutzerspezifischen Verbindungen aufbauen.
  // FreeLLM bleibt eine separate Discovery-Quelle über /api/providers/catalog.
  const providers = buildProviderRegistry(process.env, customProviders);
  const staticCatalog = flattenCatalog(providers);
  const catalog = mergeCatalogWithCapabilities(staticCatalog, capabilities);
  const resolvedPolicies = policies ?? [];
  const requireEuOrZeroRetention = resolvedPolicies.some(
    (policy) =>
      policy.isActive &&
      policy.ruleType === "privacy" &&
      policy.config.requireEuOrZeroRetention === true
  );

  return {
    providers,
    catalog,
    evidence,
    agents,
    policies: resolvedPolicies,
    requireEuOrZeroRetention,
    hasConnectedModel: catalog.some((model) => model.isAvailable),
    connectedProviderCount: getConnectedProviderCount(providers),
  };
}
