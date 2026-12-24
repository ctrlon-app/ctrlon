import { createTemplateSchema } from "@/lib/ai/schemas";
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

  const { data, error } = await auth.supabase
    .from("mission_templates")
    .select("*")
    .eq("user_id", auth.user.id)
    .order("updated_at", { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("TEMPLATES LIST ERROR", error.code ?? "unknown");
    return jsonError("Vorlagen konnten nicht geladen werden.", 500);
  }

  return Response.json({ templates: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) return jsonError("Vorlagen sind derzeit nicht verfügbar.", 503);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = createTemplateSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }
  const input = parsed.data;

  if (input.source_mission_id) {
    const { data: mission, error: missionError } = await auth.supabase
      .from("missions")
      .select("id")
      .eq("id", input.source_mission_id)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (missionError || !mission) {
      return jsonError("Quell-Mission nicht gefunden.", 400);
    }
  }

  const { data: inserted, error } = await auth.supabase
    .from("mission_templates")
    .insert({
      user_id: auth.user.id,
      name: input.name,
      description: input.description,
      task_type: input.task_type,
      goal_template: input.goal_template,
      cost_mode: input.cost_mode,
      steps_json: input.steps,
      source_mission_id: input.source_mission_id ?? null,
    })
    .select("*")
    .single();

  if (error || !inserted) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("TEMPLATE CREATE ERROR", error?.code ?? "unknown");
    return jsonError("Vorlage konnte nicht erstellt werden.", 500);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "template.created",
    payload: {
      template_id: (inserted as { id: string }).id,
      step_count: input.steps.length,
    },
  });

  return Response.json({ template: inserted }, { status: 201 });
}
