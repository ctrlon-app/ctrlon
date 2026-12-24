import { getAdminClient, getAuth, jsonError } from "@/lib/server/core";
import { loadLearningDashboard } from "@/lib/learning/service";
import { isMissingTableError } from "@/lib/server/route-utils";

export async function GET() {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Learning Engine ist derzeit nicht verfügbar.", 503);
  }

  try {
    const data = await loadLearningDashboard({
      admin,
      userId: auth.user.id,
    });
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (isMissingTableError(error as { code?: string })) {
      return jsonError(
        "Learning-Engine-Tabellen sind nicht verfügbar (Migration fehlt).",
        503
      );
    }
    console.error("LEARNING DASHBOARD ERROR");
    return jsonError("Learning-Dashboard konnte nicht geladen werden.", 500);
  }
}
