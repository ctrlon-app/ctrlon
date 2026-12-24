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

const updateOrgSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
});

const orgIdSchema = z.string().uuid();

async function verifyOrgAccess(
  admin: SupabaseClient,
  organizationId: string,
  userId: string
): Promise<{ ok: boolean; role?: string; error?: Response }> {
  const { data, error } = await admin
    .from("organization_members")
    .select("role")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return { ok: false, error: jsonError("Organisationen sind derzeit nicht verfügbar.", 503) };
    }
    console.error("ORG ACCESS CHECK ERROR", error.code ?? "unknown");
    return { ok: false, error: jsonError("Zugriffsprüfung fehlgeschlagen.", 500) };
  }

  if (!data) {
    return { ok: false, error: jsonError("Kein Zugriff auf diese Organisation.", 403) };
  }

  return { ok: true, role: (data as { role: string }).role };
}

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

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!orgIdSchema.safeParse(id).success) {
    return jsonError("Ungültige Organisations-ID.", 400);
  }

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
  }

  const access = await verifyOrgAccess(admin, id, auth.user.id);
  if (!access.ok) return access.error!;

  const { data: org, error: orgError } = await admin
    .from("organizations")
    .select("id, name, owner_id, created_at, updated_at")
    .eq("id", id)
    .maybeSingle();

  if (orgError || !org) {
    return jsonError("Organisation nicht gefunden.", 404);
  }

  const { data: members, error: membersError } = await admin
    .from("organization_members")
    .select("user_id, role, created_at")
    .eq("organization_id", id);

  if (membersError) {
    console.error("ORG MEMBERS LOAD ERROR", membersError.code ?? "unknown");
  }

  const userIds = (members ?? []).map((m) => m.user_id);
  let profiles: Array<{ id: string; display_name: string | null }> = [];
  if (userIds.length > 0) {
    const { data: profileData } = await admin
      .from("profiles")
      .select("id, display_name")
      .in("id", userIds);
    profiles = profileData ?? [];
  }

  return Response.json({
    organization: {
      ...org,
      members: (members ?? []).map((member) => {
        const profile = profiles.find((p) => p.id === member.user_id);
        return {
          ...member,
          display_name: profile?.display_name ?? null,
        };
      }),
    },
  });
}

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
    return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
  }

  const { id } = await params;
  if (!orgIdSchema.safeParse(id).success) {
    return jsonError("Ungültige Organisations-ID.", 400);
  }

  const adminCheck = await verifyOrgAdmin(admin, id, auth.user.id);
  if (!adminCheck.ok) return adminCheck.error!;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = updateOrgSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte gib einen gültigen Organisationsnamen an.", 400);
  }

  const { data: updated, error: updateError } = await admin
    .from("organizations")
    .update({ name: parsed.data.name, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id, name, owner_id, created_at, updated_at")
    .single();

  if (updateError || !updated) {
    if (isMissingTableError(updateError)) {
      return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
    }
    console.error("ORG UPDATE ERROR", updateError?.code ?? "unknown");
    return jsonError("Organisation konnte nicht aktualisiert werden.", 500);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "organization.updated",
    payload: { organization_id: id, name: parsed.data.name },
  });

  return Response.json({ organization: updated });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
  }

  const { id } = await params;
  if (!orgIdSchema.safeParse(id).success) {
    return jsonError("Ungültige Organisations-ID.", 400);
  }

  const { data: org, error: orgError } = await admin
    .from("organizations")
    .select("owner_id")
    .eq("id", id)
    .maybeSingle();

  if (orgError || !org) {
    return jsonError("Organisation nicht gefunden.", 404);
  }

  if ((org as { owner_id: string }).owner_id !== auth.user.id) {
    return jsonError("Nur der Eigentümer kann die Organisation löschen.", 403);
  }

  const { error: deleteError } = await admin.from("organizations").delete().eq("id", id).eq("owner_id", auth.user.id);

  if (deleteError) {
    if (isMissingTableError(deleteError)) {
      return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
    }
    console.error("ORG DELETE ERROR", deleteError.code ?? "unknown");
    return jsonError("Organisation konnte nicht gelöscht werden.", 500);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "organization.deleted",
    payload: { organization_id: id },
  });

  return Response.json({ ok: true, deleted: true });
}