import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createDistributedRateLimiter,
  type RpcCapableClient,
} from "@/lib/rate-limit";
import {
  getAdminClient,
  getAuth,
  jsonError,
  writeAuditEvent,
  type AppSupabaseClient,
  type AuditActor,
} from "@/lib/server/core";
import type {
  ApprovalRow,
  AuditEventRow,
  MissionDetail,
  MissionEvaluationRow,
  MissionRow,
  MissionRunLogRow,
  MissionStepRow,
} from "./rows";
import { policyConfigSchema, policyRowSchema } from "./schemas";
import type { AutonomyLevel, PolicyRule } from "./types";

export type MissionSupabaseClient = AppSupabaseClient;

export {
  getAdminClient,
  jsonError,
  writeAuditEvent,
  type AuditActor,
};

export const getMissionAuth = getAuth;

export const checkMissionMutationRateLimit = createDistributedRateLimiter({
  maxRequests: 30,
  windowMs: 5 * 60 * 1000,
  namespace: "mission_mutation",
  getClient: () => getAdminClient() as RpcCapableClient | null,
});

export function parsePolicies(rows: unknown[]): PolicyRule[] {
  const policies: PolicyRule[] = [];

  for (const row of rows) {
    const rowParsed = policyRowSchema.safeParse(row);
    if (!rowParsed.success) continue;

    const configParsed = policyConfigSchema.safeParse(
      rowParsed.data.config_json ?? {}
    );
    if (!configParsed.success) {
      console.error("POLICY CONFIG INVALID", rowParsed.data.id);
      continue;
    }

    policies.push({
      id: rowParsed.data.id,
      ruleType: rowParsed.data.rule_type,
      name: rowParsed.data.name,
      isActive: rowParsed.data.is_active,
      config: configParsed.data,
    });
  }

  return policies;
}

export type PoliciesLoadResult =
  | { ok: true; policies: PolicyRule[] }
  | { ok: false; missingMigration: boolean };

export async function loadActivePoliciesDetailed(
  supabase: MissionSupabaseClient,
  userId: string
): Promise<PoliciesLoadResult> {
  const { data, error } = await supabase
    .from("policies")
    .select("id, rule_type, name, config_json, is_active")
    .eq("user_id", userId)
    .eq("is_active", true);

  if (error) {
    const missingMigration =
      error.code === "42P01" || error.code === "PGRST205";
    if (!missingMigration) {
      console.error("POLICIES LOAD ERROR", error.code ?? "unknown");
    }
    return { ok: false, missingMigration };
  }

  return { ok: true, policies: parsePolicies(data ?? []) };
}

export async function loadActivePolicies(
  supabase: MissionSupabaseClient,
  userId: string
): Promise<PolicyRule[] | null> {
  const result = await loadActivePoliciesDetailed(supabase, userId);
  return result.ok ? result.policies : null;
}

/**
 * Liest die Autonomiestufe des Nutzers. Fehlt die Spalte (Migration noch nicht
 * angewendet), gilt die sichere Standardstufe "controlled".
 */
export async function loadAutonomyLevel(
  supabase: MissionSupabaseClient,
  userId: string
): Promise<AutonomyLevel> {
  const { data, error } = await supabase
    .from("profiles")
    .select("autonomy_level")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    if (error.code !== "42703" && error.code !== "42P01" && error.code !== "PGRST205") {
      console.error("AUTONOMY LOAD ERROR", error.code ?? "unknown");
    }
    return "controlled";
  }

  const raw = (data as { autonomy_level?: unknown } | null)?.autonomy_level;
  if (raw === "assisted" || raw === "extended" || raw === "controlled") {
    return raw;
  }
  return "controlled";
}

export async function getMissionForUser(
  supabase: MissionSupabaseClient,
  missionId: string,
  userId: string
): Promise<MissionRow | null> {
  const { data, error } = await supabase
    .from("missions")
    .select("*")
    .eq("id", missionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    console.error("MISSION LOAD ERROR", error.code ?? "unknown");
    return null;
  }

  return (data as MissionRow | null) ?? null;
}

export async function getMissionDetail(
  supabase: MissionSupabaseClient,
  missionId: string,
  userId: string
): Promise<MissionDetail | null> {
  const mission = await getMissionForUser(supabase, missionId, userId);
  if (!mission) return null;

  const [stepsRes, approvalsRes, auditRes, evaluationsRes, runLogsRes] =
    await Promise.all([
      supabase
        .from("mission_steps")
        .select("*")
        .eq("mission_id", mission.id)
        .eq("user_id", userId)
        .order("plan_version", { ascending: true })
        .order("step_order", { ascending: true }),
      supabase
        .from("approvals")
        .select("*")
        .eq("mission_id", mission.id)
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      supabase
        .from("audit_events")
        .select("*")
        .eq("mission_id", mission.id)
        .eq("user_id", userId)
        .order("created_at", { ascending: true })
        .limit(200),
      supabase
        .from("mission_evaluations")
        .select("*")
        .eq("mission_id", mission.id)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("run_logs")
        .select(
          "id, mission_id, run_id, step_id, agent_key, level, event_type, message, data_json, created_at"
        )
        .eq("mission_id", mission.id)
        .eq("user_id", userId)
        .order("created_at", { ascending: true })
        .limit(200),
    ]);

  if (stepsRes.error || approvalsRes.error || auditRes.error) {
    console.error(
      "MISSION DETAIL ERROR",
      stepsRes.error?.code ??
        approvalsRes.error?.code ??
        auditRes.error?.code ??
        "unknown"
    );
    return null;
  }

  const isMissingTable = (code: string | undefined) =>
    code === "42P01" || code === "PGRST205";

  if (evaluationsRes.error && !isMissingTable(evaluationsRes.error.code)) {
    console.error("MISSION EVALUATIONS LOAD ERROR", evaluationsRes.error.code ?? "unknown");
  }
  if (runLogsRes.error && !isMissingTable(runLogsRes.error.code)) {
    console.error("MISSION RUN LOGS LOAD ERROR", runLogsRes.error.code ?? "unknown");
  }

  return {
    mission,
    steps: (stepsRes.data ?? []) as MissionStepRow[],
    approvals: (approvalsRes.data ?? []) as ApprovalRow[],
    auditEvents: (auditRes.data ?? []) as AuditEventRow[],
    evaluations: (evaluationsRes.data ?? []) as MissionEvaluationRow[],
    runLogs: (runLogsRes.data ?? []) as MissionRunLogRow[],
  };
}

export function isMissingAdmin(admin: SupabaseClient | null): admin is null {
  return admin === null;
}
