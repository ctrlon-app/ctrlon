import { z } from "zod";
import { applyTemplateSchema, templateStepListSchema } from "@/lib/ai/schemas";
import {
  getAdminClient,
  getMissionAuth,
  jsonError,
  writeAuditEvent,
} from "@/lib/missions/server";
import { savePlanForMission } from "@/lib/missions/plan-service";
import type { MissionRow } from "@/lib/missions/rows";
import { resolveEffectiveCostMode } from "@/lib/ai/pricing";
import { isMissingTableError } from "@/lib/server/route-utils";
import { checkRateLimit, executionRateLimit, readJsonBody } from "@/lib/server/route-utils";

const idSchema = z.string().uuid();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getMissionAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(executionRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Vorlagen sind derzeit nicht verfügbar.", 503);
  }

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültige Vorlage.", 400);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsedBody = applyTemplateSchema.safeParse(body.data ?? {});
  if (!parsedBody.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  const { data: templateRow, error: templateError } = await auth.supabase
    .from("mission_templates")
    .select("*")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .eq("is_active", true)
    .maybeSingle();

  if (templateError) {
    if (isMissingTableError(templateError)) {
      return jsonError(
        "Diese Funktion erfordert eine noch nicht angewendete Datenbank-Migration.",
        503
      );
    }
    console.error("TEMPLATE LOAD ERROR", templateError.code ?? "unknown");
    return jsonError("Vorlage konnte nicht geladen werden.", 500);
  }
  if (!templateRow) return jsonError("Vorlage nicht gefunden.", 404);

  const template = templateRow as {
    id: string;
    name: string;
    description: string;
    task_type: string;
    goal_template: string;
    cost_mode: string;
    steps_json: unknown;
  };

  const effectiveCostMode = resolveEffectiveCostMode(template.cost_mode as never, process.env);
  if (effectiveCostMode !== template.cost_mode) {
    return jsonError(
      `Der Kostenmodus der Vorlage ist serverseitig auf "${effectiveCostMode}" begrenzt.`,
      422
    );
  }

  const parsedSteps = templateStepListSchema.safeParse(template.steps_json ?? []);
  if (!parsedSteps.success) {
    return jsonError("Die Vorlage enthält ungültige Schritte.", 422);
  }

  const goal = parsedBody.data.goal ?? template.goal_template;

  const { data: missionData, error: missionError } = await auth.supabase
    .from("missions")
    .insert({
      user_id: auth.user.id,
      // Keep compatibility with the legacy production missions schema.
      title: goal.trim().replace(/\s+/g, " ").slice(0, 180),
      goal,
      task_type: template.task_type,
      cost_mode: template.cost_mode,
      status: "draft",
      context_json: { template_id: template.id, template_name: template.name },
    })
    .select("*")
    .single();

  if (missionError || !missionData) {
    console.error("TEMPLATE APPLY MISSION ERROR", missionError?.code ?? "unknown");
    return jsonError("Mission konnte nicht erstellt werden.", 500);
  }
  const mission = missionData as MissionRow;

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    missionId: mission.id,
    actor: "user",
    eventType: "mission.created",
    payload: { status: "draft", cost_mode: template.cost_mode, task_type: template.task_type, template_id: template.id },
  });

  let finalMission: MissionRow = mission;
  let steps: unknown[] = [];

  if (parsedSteps.data.length > 0) {
    const planResult = await savePlanForMission({
      supabase: auth.supabase,
      admin,
      userId: auth.user.id,
      mission,
      steps: parsedSteps.data.map((step, index) => ({
        step_order: index + 1,
        title: step.title,
        action_type: step.action_type,
        model_slug: step.model_slug ?? null,
        estimated_cost_eur: step.estimated_cost_eur ?? 0,
        requires_document_permission: step.requires_document_permission ?? false,
        input_json: {
          instructions: step.instructions ?? "",
          template_id: template.id,
        },
      })),
    });

    if (!planResult.ok) {
      const { error: rollbackError } = await admin
        .from("missions")
        .delete()
        .eq("id", mission.id)
        .eq("user_id", auth.user.id);
      if (rollbackError) {
        console.error("TEMPLATE APPLY ROLLBACK ERROR", rollbackError.code ?? "unknown");
      }
      return jsonError(planResult.error, planResult.status, { extra: planResult.extra });
    }

    finalMission = planResult.mission;
    steps = planResult.steps;
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    missionId: mission.id,
    actor: "user",
    eventType: "template.applied",
    payload: { template_id: template.id, step_count: parsedSteps.data.length },
  });

  return Response.json({ mission: finalMission, steps }, { status: 201 });
}
