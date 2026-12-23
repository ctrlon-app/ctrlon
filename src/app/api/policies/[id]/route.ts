import { z } from "zod";
import { updatePolicySchema } from "@/lib/ai/schemas";
import {
  getAdminClient,
  getAuth,
  jsonError,
  writeAuditEvent,
} from "@/lib/server/core";
import {
  checkRateLimit,
  mutationRateLimit,
  readJsonBody,
} from "@/lib/server/route-utils";

const idSchema = z.string().uuid();

const updateSchema = updatePolicySchema.refine(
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
  if (!admin) return jsonError("Regeln sind derzeit nicht verfügbar.", 503);

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültige Regel.", 400);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = updateSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) patch.name = parsed.data.name;
  if (parsed.data.config_json !== undefined) {
    if (Object.keys(parsed.data.config_json).length === 0) {
      return jsonError("Bitte konfiguriere mindestens eine Regel.", 400);
    }
    patch.config_json = parsed.data.config_json;
  }
  if (parsed.data.is_active !== undefined) {
    patch.is_active = parsed.data.is_active;
  }

  const { data: updated, error } = await auth.supabase
    .from("policies")
    .update(patch)
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    console.error("POLICY UPDATE ERROR", error.code ?? "unknown");
    return jsonError("Regel konnte nicht aktualisiert werden.", 500);
  }
  if (!updated) {
    return jsonError("Regel nicht gefunden.", 404);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "policy.updated",
    payload: { policy_id: id, fields: Object.keys(patch) },
  });

  return Response.json({ policy: updated });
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
  if (!admin) return jsonError("Regeln sind derzeit nicht verfügbar.", 503);

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültige Regel.", 400);
  }

  const { data: deleted, error } = await auth.supabase
    .from("policies")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("id");

  if (error) {
    console.error("POLICY DELETE ERROR", error.code ?? "unknown");
    return jsonError("Regel konnte nicht gelöscht werden.", 500);
  }
  if (!deleted || deleted.length === 0) {
    return jsonError("Regel nicht gefunden.", 404);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "policy.deleted",
    payload: { policy_id: id },
  });

  return Response.json({ deleted: true });
}
