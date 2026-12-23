import { createPolicySchema } from "@/lib/ai/schemas";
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

export async function GET() {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from("policies")
    .select("id, rule_type, name, config_json, is_active, created_at, updated_at")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("POLICIES LIST ERROR", error.code ?? "unknown");
    return jsonError("Regeln konnten nicht geladen werden.", 500);
  }

  return Response.json({ policies: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) return jsonError("Regeln sind derzeit nicht verfügbar.", 503);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = createPolicySchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  if (Object.keys(parsed.data.config_json).length === 0) {
    return jsonError("Bitte konfiguriere mindestens eine Regel.", 400);
  }

  const { data: inserted, error } = await auth.supabase
    .from("policies")
    .insert({
      user_id: auth.user.id,
      rule_type: parsed.data.rule_type,
      name: parsed.data.name,
      config_json: parsed.data.config_json,
      is_active: parsed.data.is_active,
    })
    .select("*")
    .single();

  if (error || !inserted) {
    console.error("POLICY CREATE ERROR", error?.code ?? "unknown");
    return jsonError("Regel konnte nicht erstellt werden.", 500);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "policy.created",
    payload: {
      policy_id: (inserted as { id: string }).id,
      rule_type: parsed.data.rule_type,
    },
  });

  return Response.json({ policy: inserted }, { status: 201 });
}
