import { z } from "zod";
import { updateTemplateSchema } from "@/lib/ai/schemas";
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

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültige Vorlage.", 400);
  }

  const { data, error } = await auth.supabase
    .from("mission_templates")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("TEMPLATE LOAD ERROR", error.code ?? "unknown");
    return jsonError("Vorlage konnte nicht geladen werden.", 500);
  }
  if (!data) return jsonError("Vorlage nicht gefunden.", 404);
  return Response.json({ template: data });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültige Vorlage.", 400);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = updateTemplateSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) patch.name = parsed.data.name;
  if (parsed.data.description !== undefined) patch.description = parsed.data.description;
  if (parsed.data.task_type !== undefined) patch.task_type = parsed.data.task_type;
  if (parsed.data.goal_template !== undefined) patch.goal_template = parsed.data.goal_template;
  if (parsed.data.cost_mode !== undefined) patch.cost_mode = parsed.data.cost_mode;
  if (parsed.data.steps !== undefined) patch.steps_json = parsed.data.steps;
  if (parsed.data.is_active !== undefined) patch.is_active = parsed.data.is_active;

  if (Object.keys(patch).length === 0) {
    return jsonError("Keine Änderungen angegeben.", 400);
  }

  const { data: updated, error } = await auth.supabase
    .from("mission_templates")
    .update(patch)
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("TEMPLATE UPDATE ERROR", error.code ?? "unknown");
    return jsonError("Vorlage konnte nicht aktualisiert werden.", 500);
  }
  if (!updated) return jsonError("Vorlage nicht gefunden.", 404);

  return Response.json({ template: updated });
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
  if (!admin) return jsonError("Vorlagen sind derzeit nicht verfügbar.", 503);

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültige Vorlage.", 400);
  }

  const { data: deleted, error } = await auth.supabase
    .from("mission_templates")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("id");

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("TEMPLATE DELETE ERROR", error.code ?? "unknown");
    return jsonError("Vorlage konnte nicht gelöscht werden.", 500);
  }
  if (!deleted || deleted.length === 0) {
    return jsonError("Vorlage nicht gefunden.", 404);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "template.deleted",
    payload: { template_id: id },
  });

  return Response.json({ ok: true });
}
