import { z } from "zod";
import { getAdminClient, getAuth, jsonError } from "@/lib/server/core";
import {
  checkRateLimit,
  mutationRateLimit,
  readJsonBody,
} from "@/lib/server/route-utils";
import { approveLearningCandidate } from "@/lib/learning/service";

const bodySchema = z.object({
  confirm: z.boolean().optional(),
});

const idSchema = z.string().uuid();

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
    return jsonError("Learning Engine ist derzeit nicht verfügbar.", 503);
  }

  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return jsonError("Ungültige Kandidaten-ID.", 400);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Ungültige Anfrage.", 400);
  }

  const result = await approveLearningCandidate({
    admin,
    userId: auth.user.id,
    candidateId: id,
    confirm: parsed.data.confirm === true,
  });

  if (!result.ok) {
    return jsonError(result.error, result.status, { extra: result.extra });
  }

  return Response.json({
    ok: true,
    candidate: result.candidate,
    insight: result.insight,
    superseded_candidate_ids: result.supersededCandidateIds,
    safety: {
      approved_by: auth.user.id,
      explicit_confirmation: true,
      note: "Freigabe ausschließlich durch angemeldeten Nutzer; Sicherheits-, Kosten- und Freigaberegeln bleiben unverändert.",
    },
  });
}
