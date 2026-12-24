import { z } from "zod";
import { updateAgentSchema } from "@/lib/ai/schemas";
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

const idSchema = z.string().uuid();

const updateSchema = updateAgentSchema.refine(
  (value) => Object.keys(value).length > 0,
  { message: "Keine Änderungen angegeben." }
);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) return jsonError("Agenten sind derzeit nicht verfügbar.", 503);

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültiger Agent.", 400);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = updateSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  const patch: Record<string, unknown> = {};
  const data = parsed.data;
  if (data.name !== undefined) patch.name = data.name;
  if (data.role !== undefined) patch.role = data.role;
  if (data.description !== undefined) patch.description = data.description;
  if (data.system_prompt !== undefined) patch.system_prompt = data.system_prompt;
  if (data.capabilities !== undefined) patch.capabilities = data.capabilities;
  if (data.preferred_model_slug !== undefined) {
    patch.preferred_model_slug = data.preferred_model_slug;
  }
  if (data.permissions_json !== undefined) {
    patch.permissions_json = data.permissions_json;
  }
  if (data.is_active !== undefined) patch.is_active = data.is_active;

  const { data: updated, error } = await auth.supabase
    .from("agents")
    .update(patch)
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("AGENT UPDATE ERROR", error.code ?? "unknown");
    return jsonError("Agent konnte nicht aktualisiert werden.", 500);
  }
  if (!updated) {
    return jsonError("Agent nicht gefunden.", 404);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "agent.updated",
    payload: { agent_id: id, fields: Object.keys(patch) },
  });

  return Response.json({ agent: updated });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) return jsonError("Agenten sind derzeit nicht verfügbar.", 503);

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültiger Agent.", 400);
  }

  const { data: deleted, error } = await auth.supabase
    .from("agents")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("id");

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("AGENT DELETE ERROR", error.code ?? "unknown");
    return jsonError("Agent konnte nicht gelöscht werden.", 500);
  }
  if (!deleted || deleted.length === 0) {
    return jsonError("Agent nicht gefunden.", 404);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "agent.deleted",
    payload: { agent_id: id },
  });

  return Response.json({ deleted: true });
}
