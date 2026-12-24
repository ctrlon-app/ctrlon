import { z } from "zod";
import {
  getAdminClient,
  getAuth,
  jsonError,
  writeAuditEvent,
} from "@/lib/server/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  checkRateLimit,
  isMissingTableError,
  mutationRateLimit,
  readJsonBody,
} from "@/lib/server/route-utils";

const updateMemberSchema = z.object({
  role: z.enum(["admin", "member"]),
});

const orgIdSchema = z.string().uuid();
const userIdSchema = z.string().uuid();

async function verifyOrgAdmin(
  admin: SupabaseClient,
  organizationId: string,
  userId: string
): Promise<{ ok: boolean; error?: Response }> {
  const { data, error } = await admin.rpc("ctrlon_is_org_admin_for_user", { p_org_id: organizationId, p_user_id: userId });
  if (error) {
    console.error("ORG ADMIN CHECK ERROR", error.code ?? "unknown");
    return { ok: false, error: jsonError("Admin-Prüfung fehlgeschlagen.", 500) };
  }
  if (!data) {
    return { ok: false, error: jsonError("Admin-Rechte erforderlich.", 403) };
  }
  return { ok: true };
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; userId: string }> }
) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
  }

  const { id, userId } = await params;
  if (!orgIdSchema.safeParse(id).success || !userIdSchema.safeParse(userId).success) {
    return jsonError("Ungültige IDs.", 400);
  }

  if (userId === auth.user.id) {
    return jsonError("Du kannst deine eigene Rolle nicht ändern.", 400);
  }

  const adminCheck = await verifyOrgAdmin(admin, id, auth.user.id);
  if (!adminCheck.ok) return adminCheck.error!;

  const { data: targetMember } = await admin
    .from("organization_members")
    .select("role")
    .eq("organization_id", id)
    .eq("user_id", userId)
    .maybeSingle();

  if (!targetMember) {
    return jsonError("Mitglied nicht gefunden.", 404);
  }

  if ((targetMember as { role: string }).role === "owner") {
    return jsonError("Die Eigentümer-Rolle kann nicht geändert werden.", 403);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = updateMemberSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Ungültige Rolle.", 400);
  }

  const { data: updated, error: updateError } = await admin
    .from("organization_members")
    .update({ role: parsed.data.role })
    .eq("organization_id", id)
    .eq("user_id", userId)
    .select("user_id, role, created_at")
    .single();

  if (updateError || !updated) {
    if (isMissingTableError(updateError)) {
      return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
    }
    console.error("ORG MEMBER UPDATE ERROR", updateError?.code ?? "unknown");
    return jsonError("Rolle konnte nicht aktualisiert werden.", 500);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "organization.member_role_updated",
    payload: { organization_id: id, target_user_id: userId, new_role: parsed.data.role },
  });

  return Response.json({ member: updated });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; userId: string }> }
) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
  }

  const { id, userId } = await params;
  if (!orgIdSchema.safeParse(id).success || !userIdSchema.safeParse(userId).success) {
    return jsonError("Ungültige IDs.", 400);
  }

  if (userId === auth.user.id) {
    return jsonError("Du kannst dich nicht selbst entfernen. Übertrage zuerst das Eigentum.", 400);
  }

  const adminCheck = await verifyOrgAdmin(admin, id, auth.user.id);
  if (!adminCheck.ok) return adminCheck.error!;

  const { data: targetMember } = await admin
    .from("organization_members")
    .select("role")
    .eq("organization_id", id)
    .eq("user_id", userId)
    .maybeSingle();

  if (!targetMember) {
    return jsonError("Mitglied nicht gefunden.", 404);
  }

  if ((targetMember as { role: string }).role === "owner") {
    return jsonError("Der Eigentümer kann nicht entfernt werden.", 403);
  }

  const { error: deleteError } = await admin
    .from("organization_members")
    .delete()
    .eq("organization_id", id)
    .eq("user_id", userId);

  if (deleteError) {
    if (isMissingTableError(deleteError)) {
      return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
    }
    console.error("ORG MEMBER DELETE ERROR", deleteError.code ?? "unknown");
    return jsonError("Mitglied konnte nicht entfernt werden.", 500);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "organization.member_removed",
    payload: { organization_id: id, removed_user_id: userId },
  });

  return Response.json({ ok: true, removed: true });
}