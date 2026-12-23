import { z } from "zod";
import { updateMemorySchema } from "@/lib/ai/schemas";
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

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Mission Memory ist derzeit nicht verfügbar.", 503);
  }

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültiger Memory-Eintrag.", 400);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = updateMemorySchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.title !== undefined) patch.title = parsed.data.title;
  if (parsed.data.confidence !== undefined) {
    patch.confidence = parsed.data.confidence;
  }
  if (parsed.data.is_active !== undefined) {
    patch.is_active = parsed.data.is_active;
  }

  const { data: updated, error } = await auth.supabase
    .from("mission_memory")
    .update(patch)
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("MEMORY UPDATE ERROR", error.code ?? "unknown");
    return jsonError("Memory-Eintrag konnte nicht aktualisiert werden.", 500);
  }
  if (!updated) {
    return jsonError("Memory-Eintrag nicht gefunden.", 404);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "memory.updated",
    payload: { memory_id: id, fields: Object.keys(patch) },
  });

  return Response.json({ memory: updated });
}
