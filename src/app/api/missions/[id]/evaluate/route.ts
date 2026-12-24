import {
  getAdminClient,
  getMissionAuth,
  getMissionForUser,
  jsonError,
} from "@/lib/missions/server";
import { missionIdSchema } from "@/lib/missions/schemas";
import { evaluateMissionSchema } from "@/lib/ai/schemas";
import { evaluateAndRecordOutcome } from "@/lib/optimizer/service";
import {
  checkRateLimit,
  mutationRateLimit,
  readJsonBody,
} from "@/lib/server/route-utils";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getMissionAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Missionen sind derzeit nicht verfügbar.", 503);
  }

  const { id } = await params;
  if (!missionIdSchema.safeParse(id).success) {
    return jsonError("Ungültige Mission.", 400);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = evaluateMissionSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bewertung ist ungültig.", 400);
  }

  const mission = await getMissionForUser(auth.supabase, id, auth.user.id);
  if (!mission) {
    return jsonError("Mission nicht gefunden.", 404);
  }

  if (mission.status !== "completed" && mission.status !== "failed") {
    return jsonError(
      "Nur abgeschlossene oder fehlgeschlagene Missionen können bewertet werden.",
      409
    );
  }

  const result = await evaluateAndRecordOutcome({
    supabase: auth.supabase,
    admin,
    userId: auth.user.id,
    missionId: mission.id,
    userRating: parsed.data.user_rating ?? null,
    correctionNotes: parsed.data.correction_notes ?? null,
  });

  if (!result.ok) {
    return jsonError(result.error, result.status);
  }

  return Response.json({
    evaluation: result.evaluation,
    outcome: result.outcome,
    memory: result.memory,
    evidenceUpdated: result.evidenceUpdated,
    learning: result.learning,
    learningMonitoring: result.learningMonitoring,
  });
}
