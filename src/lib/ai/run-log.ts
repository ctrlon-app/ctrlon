import type { SupabaseClient } from "@supabase/supabase-js";

export type RunLogLevel = "info" | "warn" | "error";

export interface RunLogContext {
  userId: string;
  missionId: string;
  runId?: string | null;
  stepId?: string | null;
  agentKey?: string | null;
}

export interface RunLogEntry {
  level: RunLogLevel;
  eventType: string;
  message: string;
  data?: Record<string, unknown>;
  stepId?: string | null;
  agentKey?: string | null;
}

export type RunLogger = (entry: RunLogEntry) => Promise<void>;

export function createRunLogger(
  admin: SupabaseClient,
  context: RunLogContext
): RunLogger {
  return async (entry) => {
    const { error } = await admin.from("run_logs").insert({
      user_id: context.userId,
      mission_id: context.missionId,
      run_id: context.runId ?? null,
      step_id: entry.stepId ?? context.stepId ?? null,
      agent_key: entry.agentKey ?? context.agentKey ?? null,
      level: entry.level,
      event_type: entry.eventType,
      message: entry.message.slice(0, 2000),
      data_json: entry.data ?? {},
    });

    if (error) {
      console.error("RUN LOG WRITE ERROR", error.code ?? "unknown");
    }
  };
}
