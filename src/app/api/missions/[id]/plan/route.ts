import {
  checkMissionMutationRateLimit,
  getAdminClient,
  getMissionAuth,
  getMissionForUser,
  jsonError,
} from "@/lib/missions/server";
import { savePlanForMission } from "@/lib/missions/plan-service";
import { missionIdSchema, savePlanSchema } from "@/lib/missions/schemas";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getMissionAuth();
  if (!auth.ok) return auth.response;

  const rate = await checkMissionMutationRateLimit(auth.user.id);
  if (!rate.allowed) {
    return jsonError(
      "Du hast zu viele Anfragen in kurzer Zeit gesendet. Bitte warte kurz.",
      429,
      { headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Missionen sind derzeit nicht verfügbar.", 503);
  }

  const { id } = await params;
  if (!missionIdSchema.safeParse(id).success) {
    return jsonError("Ungültige Mission.", 400);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Ungültige Anfrage.", 400);
  }

  const parsed = savePlanSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError("Planformat oder -länge ungültig.", 400);
  }

  const mission = await getMissionForUser(auth.supabase, id, auth.user.id);
  if (!mission) {
    return jsonError("Mission nicht gefunden.", 404);
  }

  const result = await savePlanForMission({
    supabase: auth.supabase,
    admin,
    userId: auth.user.id,
    mission,
    steps: parsed.data.steps.map((step) => ({
      ...step,
      input_json: step.input_json as Record<string, unknown>,
    })),
  });

  if (!result.ok) {
    return jsonError(result.error, result.status, { extra: result.extra });
  }

  return Response.json(
    {
      mission: result.mission,
      steps: result.steps,
    },
    { status: 201 }
  );
}
