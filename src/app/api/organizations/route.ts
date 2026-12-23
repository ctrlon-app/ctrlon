import { createOrganizationSchema } from "@/lib/ai/schemas";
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

  const { data: organizations, error } = await auth.supabase
    .from("organizations")
    .select("id, name, owner_id, created_at, updated_at")
    .order("created_at", { ascending: true });

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("ORGANIZATIONS LIST ERROR", error.code ?? "unknown");
    return jsonError("Organisationen konnten nicht geladen werden.", 500);
  }

  const orgIds = (organizations ?? []).map((org) => (org as { id: string }).id);
  let members: Array<{ organization_id: string; user_id: string; role: string }> = [];
  if (orgIds.length > 0) {
    const { data: memberRows, error: memberError } = await auth.supabase
      .from("organization_members")
      .select("organization_id, user_id, role")
      .in("organization_id", orgIds);
    if (memberError) {
      console.error("ORGANIZATION MEMBERS ERROR", memberError.code ?? "unknown");
    } else {
      members = memberRows ?? [];
    }
  }

  return Response.json({
    organizations: (organizations ?? []).map((org) => {
      const row = org as { id: string; name: string; owner_id: string; created_at: string; updated_at: string };
      return {
        ...row,
        members: members.filter((member) => member.organization_id === row.id),
      };
    }),
  });
}

export async function POST(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Organisationen sind derzeit nicht verfügbar.", 503);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = createOrganizationSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte gib einen gültigen Organisationsnamen an.", 400);
  }

  const { data: orgData, error: orgError } = await auth.supabase
    .from("organizations")
    .insert({ name: parsed.data.name, owner_id: auth.user.id })
    .select("id, name, owner_id, created_at, updated_at")
    .single();

  if (orgError || !orgData) {
    if (isMissingTableError(orgError)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("ORGANIZATION CREATE ERROR", orgError?.code ?? "unknown");
    return jsonError("Organisation konnte nicht erstellt werden.", 500);
  }

  const org = orgData as { id: string; name: string; owner_id: string; created_at: string; updated_at: string };

  const { error: memberError } = await auth.supabase
    .from("organization_members")
    .insert({
      organization_id: org.id,
      user_id: auth.user.id,
      role: "owner",
    });

  if (memberError) {
    await admin.from("organizations").delete().eq("id", org.id).eq("owner_id", auth.user.id);
    console.error("ORGANIZATION MEMBER ERROR", memberError.code ?? "unknown");
    return jsonError("Organisation konnte nicht erstellt werden.", 500);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "organization.created",
    payload: { organization_id: org.id },
  });

  return Response.json(
    {
      organization: {
        ...org,
        members: [{ organization_id: org.id, user_id: auth.user.id, role: "owner" }],
      },
    },
    { status: 201 }
  );
}
