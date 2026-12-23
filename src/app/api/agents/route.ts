import { BUILTIN_AGENTS } from "@/lib/ai/agents";
import { createAgentSchema } from "@/lib/ai/schemas";
import type { AgentRow } from "@/lib/ai/types";
import {
  getAdminClient,
  getAuth,
  jsonError,
  writeAuditEvent,
} from "@/lib/server/core";
import {
  checkRateLimit,
  isMissingTableError,
  MIGRATION_REQUIRED_MESSAGE,
  mutationRateLimit,
  readJsonBody,
} from "@/lib/server/route-utils";

export async function GET() {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from("agents")
    .select("*")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: true });

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("AGENTS LIST ERROR", error.code ?? "unknown");
    return jsonError("Agenten konnten nicht geladen werden.", 500);
  }

  return Response.json({
    builtin: BUILTIN_AGENTS,
    custom: (data ?? []) as AgentRow[],
  });
}

export async function POST(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) return jsonError("Agenten sind derzeit nicht verfügbar.", 503);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = createAgentSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  const data = parsed.data;
  if (BUILTIN_AGENTS.some((agent) => agent.key === data.key)) {
    return jsonError(
      "Dieser Schlüssel ist für einen eingebauten Agenten reserviert.",
      409
    );
  }

  const { data: inserted, error } = await auth.supabase
    .from("agents")
    .insert({
      user_id: auth.user.id,
      key: data.key,
      name: data.name,
      role: data.role,
      description: data.description,
      system_prompt: data.system_prompt,
      capabilities: data.capabilities,
      preferred_model_slug: data.preferred_model_slug ?? null,
      permissions_json: data.permissions_json,
      is_active: data.is_active,
    })
    .select("*")
    .single();

  if (error || !inserted) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    if (error?.code === "23505") {
      return jsonError(
        "Ein Agent mit diesem Schlüssel existiert bereits.",
        409
      );
    }
    console.error("AGENT CREATE ERROR", error?.code ?? "unknown");
    return jsonError("Agent konnte nicht erstellt werden.", 500);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "agent.created",
    payload: { agent_id: (inserted as AgentRow).id, key: data.key },
  });

  return Response.json({ agent: inserted }, { status: 201 });
}
