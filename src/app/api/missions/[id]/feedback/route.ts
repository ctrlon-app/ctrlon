import { missionFeedbackSchema } from "@/lib/ai/schemas";
import {
  getAdminClient,
  getMissionAuth,
  getMissionForUser,
  jsonError,
  writeAuditEvent,
} from "@/lib/missions/server";
import { missionIdSchema } from "@/lib/missions/schemas";
import { recordLearningOutcome } from "@/lib/learning/service";
import { hashObject } from "@/lib/learning/hash";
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
    return jsonError("Feedback ist derzeit nicht verfügbar.", 503);
  }

  const { id } = await params;
  if (!missionIdSchema.safeParse(id).success) {
    return jsonError("Ungültige Mission.", 400);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = missionFeedbackSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte gib eine Bewertung zwischen 1 und 5 an.", 400);
  }

  const mission = await getMissionForUser(auth.supabase, id, auth.user.id);
  if (!mission) {
    return jsonError("Mission nicht gefunden.", 404);
  }

  const { data: existing, error: loadError } = await auth.supabase
    .from("mission_evaluations")
    .select("id")
    .eq("mission_id", mission.id)
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (loadError) {
    console.error("FEEDBACK LOAD ERROR", loadError.code ?? "unknown");
    return jsonError("Feedback konnte nicht gespeichert werden.", 500);
  }

  const notes = parsed.data.notes ?? null;
  let evaluationId: string | null = null;

  if (existing) {
    evaluationId = (existing as { id: string }).id;
    const { error: updateError } = await auth.supabase
      .from("mission_evaluations")
      .update({ user_rating: parsed.data.rating, correction_notes: notes })
      .eq("id", evaluationId)
      .eq("user_id", auth.user.id);
    if (updateError) {
      console.error("FEEDBACK UPDATE ERROR", updateError.code ?? "unknown");
      return jsonError("Feedback konnte nicht gespeichert werden.", 500);
    }
  } else {
    const { data: inserted, error: insertError } = await auth.supabase
      .from("mission_evaluations")
      .insert({
        user_id: auth.user.id,
        mission_id: mission.id,
        passed_checks: mission.status === "completed",
        criteria_json: { source: "user_feedback" },
        user_rating: parsed.data.rating,
        correction_notes: notes,
      })
      .select("id")
      .single();
    if (insertError || !inserted) {
      console.error("FEEDBACK INSERT ERROR", insertError?.code ?? "unknown");
      return jsonError("Feedback konnte nicht gespeichert werden.", 500);
    }
    evaluationId = (inserted as { id: string }).id;
  }

  const learningResult = evaluationId
    ? await recordLearningOutcome({
        admin,
        userId: auth.user.id,
        missionId: mission.id,
        evaluationId,
        eventKey: `ledger:${mission.id}:feedback:${evaluationId}:${hashObject({
          rating: parsed.data.rating,
          notes: notes ?? "",
        })}`,
        userRating: parsed.data.rating,
        correctionNotes: notes,
        source: "feedback",
      })
    : null;

  if (learningResult && !learningResult.ok) {
    console.error(
      "LEARNING FEEDBACK REVISION ERROR",
      learningResult.error ?? "unknown"
    );
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    missionId: mission.id,
    actor: "user",
    eventType: "mission.feedback_recorded",
    payload: {
      evaluation_id: evaluationId,
      rating: parsed.data.rating,
      learning_outcome_id: learningResult?.ledger?.outcome_id ?? null,
      learning_revision: learningResult?.ledger?.revision ?? null,
      learning_created: learningResult?.created ?? false,
    },
  });

  return Response.json({
    ok: true,
    evaluation_id: evaluationId,
    rating: parsed.data.rating,
    learning: learningResult?.ledger ?? null,
  });
}
