import {
  createClient as createAdminSupabase,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";
import { createClient as createServerSupabase } from "@/lib/supabase/server";

export type AppSupabaseClient = Awaited<
  ReturnType<typeof createServerSupabase>
>;

export type AuthResult =
  | { ok: true; user: User; supabase: AppSupabaseClient }
  | { ok: false; response: Response };

export type AuditActor = "user" | "system" | "optimizer" | "policy";

export function jsonError(
  message: string,
  status: number,
  options: { extra?: Record<string, unknown>; headers?: HeadersInit } = {}
): Response {
  return Response.json(
    { error: message, ...(options.extra ?? {}) },
    { status, headers: options.headers }
  );
}

export async function getAuth(): Promise<AuthResult> {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    return {
      ok: false,
      response: jsonError("Authentifizierung derzeit nicht verfügbar.", 503),
    };
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { ok: false, response: jsonError("Nicht angemeldet.", 401) };
  }

  return { ok: true, user, supabase };
}

export function getAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createAdminSupabase(url, key, {
    auth: { persistSession: false },
  });
}

export async function writeAuditEvent(
  admin: SupabaseClient,
  input: {
    userId: string;
    missionId?: string | null;
    stepId?: string | null;
    actor: AuditActor;
    eventType: string;
    payload?: Record<string, unknown>;
  }
): Promise<boolean> {
  const { error } = await admin.from("audit_events").insert({
    user_id: input.userId,
    mission_id: input.missionId ?? null,
    step_id: input.stepId ?? null,
    actor: input.actor,
    event_type: input.eventType,
    payload_json: input.payload ?? {},
  });

  if (error) {
    console.error("AUDIT WRITE ERROR", error.code ?? "unknown");
    return false;
  }

  return true;
}
