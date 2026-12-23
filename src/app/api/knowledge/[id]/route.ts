import { z } from "zod";
import { updateKnowledgeSchema } from "@/lib/ai/schemas";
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

const updateSchema = updateKnowledgeSchema.refine(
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
  if (!admin) return jsonError("Wissen ist derzeit nicht verfügbar.", 503);

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültiger Wissenseintrag.", 400);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = updateSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  const { data: existingData, error: existingError } = await auth.supabase
    .from("knowledge_items")
    .select("id, version, content")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (existingError) {
    if (isMissingTableError(existingError)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("KNOWLEDGE LOAD ERROR", existingError.code ?? "unknown");
    return jsonError("Wissenseintrag konnte nicht geladen werden.", 500);
  }
  if (!existingData) {
    return jsonError("Wissenseintrag nicht gefunden.", 404);
  }

  const existing = existingData as { id: string; version: number; content: string };
  const data = parsed.data;
  const patch: Record<string, unknown> = {};
  if (data.kind !== undefined) patch.kind = data.kind;
  if (data.title !== undefined) patch.title = data.title;
  if (data.content !== undefined) {
    patch.content = data.content;
    if (data.content !== existing.content) {
      patch.version = (Number(existing.version) || 1) + 1;
    }
  }
  if (data.source_url !== undefined) patch.source_url = data.source_url;
  if (data.tags !== undefined) patch.tags = data.tags;
  if (data.is_active !== undefined) patch.is_active = data.is_active;

  const { data: updated, error } = await auth.supabase
    .from("knowledge_items")
    .update(patch)
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("KNOWLEDGE UPDATE ERROR", error.code ?? "unknown");
    return jsonError("Wissenseintrag konnte nicht aktualisiert werden.", 500);
  }
  if (!updated) {
    return jsonError("Wissenseintrag nicht gefunden.", 404);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "knowledge.updated",
    payload: { knowledge_id: id, fields: Object.keys(patch) },
  });

  return Response.json({ item: updated });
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
  if (!admin) return jsonError("Wissen ist derzeit nicht verfügbar.", 503);

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültiger Wissenseintrag.", 400);
  }

  const { data: deleted, error } = await auth.supabase
    .from("knowledge_items")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("id");

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("KNOWLEDGE DELETE ERROR", error.code ?? "unknown");
    return jsonError("Wissenseintrag konnte nicht gelöscht werden.", 500);
  }
  if (!deleted || deleted.length === 0) {
    return jsonError("Wissenseintrag nicht gefunden.", 404);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "knowledge.deleted",
    payload: { knowledge_id: id },
  });

  return Response.json({ deleted: true });
}
