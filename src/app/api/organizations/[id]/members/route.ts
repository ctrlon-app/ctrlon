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

const inviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(["admin", "member"]).default("member"),
});

const orgIdSchema = z.string().uuid();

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

  const access = await verifyOrgAdmin(admin, id, auth.user.id);
  if (!access.ok) return access.error!;

  const { data: members, error } = await admin
    .from("organization_members")
    .select("user_id, role, created_at")
    .eq("organization_id", id)
    .order("created_at", { ascending: true });

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
    }
    console.error("ORG MEMBERS LOAD ERROR", error.code ?? "unknown");
    return jsonError("Mitglieder konnten nicht geladen werden.", 500);
  }

  const userIds = (members ?? []).map((m) => m.user_id);
  let profiles: Array<{ id: string; display_name: string | null }> = [];
  if (userIds.length > 0) {
    const { data: profileData } = await admin.from("profiles").select("id, display_name").in("id", userIds);
    profiles = profileData ?? [];
  }

  return Response.json({
    members: (members ?? []).map((member) => {
      const profile = profiles.find((p) => p.id === member.user_id);
      return {
        ...member,
        display_name: profile?.display_name ?? null,
      };
    }),
  });
}

export async function POST(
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

  const parsed = inviteSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte gib eine gültige E-Mail-Adresse an.", 400);
  }

  const { data: invitee } = await admin
    .from("profiles")
    .select("id")
    .eq("email", parsed.data.email.toLowerCase())
    .maybeSingle();

  if (!invitee) {
    return jsonError("Kein Nutzer mit dieser E-Mail-Adresse gefunden.", 404);
  }

  const { data: existing } = await admin
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", id)
    .eq("user_id", invitee.id)
    .maybeSingle();

  if (existing) {
    return jsonError("Dieser Nutzer ist bereits Mitglied der Organisation.", 409);
  }

  const { data: member, error: memberError } = await admin
    .from("organization_members")
    .insert({
      organization_id: id,
      user_id: invitee.id,
      role: parsed.data.role,
    })
    .select("user_id, role, created_at")
    .single();

  if (memberError || !member) {
    if (isMissingTableError(memberError)) {
      return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
    }
    console.error("ORG MEMBER INVITE ERROR", memberError?.code ?? "unknown");
    return jsonError("Einladung konnte nicht gesendet werden.", 500);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "organization.member_invited",
    payload: { organization_id: id, invited_user_id: invitee.id, role: parsed.data.role },
  });

  return Response.json(
    {
      member: {
        ...member,
        display_name: null,
      },
    },
    { status: 201 }
  );
}