import { z } from "zod";
import { getAdminClient, getAuth, jsonError } from "@/lib/server/core";
import {
  checkRateLimit,
  mutationRateLimit,
} from "@/lib/server/route-utils";
import { rollbackLearningCandidate } from "@/lib/learning/service";

const bodySchema = z.object({
  reason: z.string().trim().max(1000).optional(),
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

  const raw = await request.text();
  let reason: string | undefined;
  if (raw.trim().length > 0) {
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(raw);
    } catch {
      return jsonError("Ungültige Anfrage.", 400);
    }
    const parsed = bodySchema.safeParse(parsedBody);
    if (!parsed.success) return jsonError("Ungültige Anfrage.", 400);
    reason = parsed.data.reason;
  }

  const result = await rollbackLearningCandidate({
    admin,
    userId: auth.user.id,
    candidateId: id,
    reason: reason ?? null,
  });

  if (!result.ok) {
    return jsonError(result.error, result.status, { extra: result.extra });
  }

  return Response.json({
    ok: true,
    candidate: result.candidate,
    message: result.message,
  });
}
