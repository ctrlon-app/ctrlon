import {
  getAdminClient,
  getMissionAuth,
  jsonError,
} from "@/lib/missions/server";
import { missionIdSchema } from "@/lib/missions/schemas";
import { executeMission } from "@/lib/missions/executor";
import { prepareExecutionJob } from "@/lib/missions/execution-runtime";
import {
  checkRateLimit,
  executionRateLimit,
} from "@/lib/server/route-utils";

export const maxDuration = 60;

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getMissionAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(executionRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Missionen sind derzeit nicht verfügbar.", 503);
  }

  const { id } = await params;
  if (!missionIdSchema.safeParse(id).success) {
    return jsonError("Ungültige Mission.", 400);
  }

  // Exklusiver Lease + persistente Job-Zeile (schützt vor Doppelausführung
  // und ermöglicht Wiederaufnahme hängengebliebener Schritte).
  const prepared = await prepareExecutionJob(admin, {
    missionId: id,
    userId: auth.user.id,
  });
  if (!prepared.ok) {
    return jsonError(
      prepared.reason === "busy"
        ? "Die Mission wird bereits ausgeführt."
        : "Die Ausführung konnte nicht vorbereitet werden. Bitte versuche es erneut.",
      prepared.reason === "busy" ? 409 : 503
    );
  }

  const handle = prepared.handle;
  try {
    const result = await executeMission({
      supabase: auth.supabase,
      admin,
      userId: auth.user.id,
      missionId: id,
    });

    if (!result.ok) {
      await handle.finish("failed", result.error);
      return jsonError(result.error, result.status, { extra: result.extra });
    }

    if (result.missionStatus === "failed") {
      await handle.finish("failed", "mission_failed");
    } else {
      await handle.finish("completed", null);
    }
    return Response.json(result);
  } catch (error) {
    console.error(
      "EXECUTION ROUTE ERROR",
      error instanceof Error ? error.message : "unknown"
    );
    await handle.finish("failed", "unexpected_error");
    return jsonError(
      "Die Ausführung ist unerwartet fehlgeschlagen. Bitte versuche es erneut.",
      500
    );
  } finally {
    await handle.cleanup();
  }
}
