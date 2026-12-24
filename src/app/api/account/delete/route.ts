import { deleteAccountSchema } from "@/lib/ai/schemas";
import { getAdminClient, getAuth, jsonError } from "@/lib/server/core";
import {
  checkRateLimit,
  mutationRateLimit,
  readJsonBody,
} from "@/lib/server/route-utils";

export async function POST(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Kontolöschung ist derzeit nicht verfügbar.", 503);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = deleteAccountSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError(
      'Bitte bestätige die Löschung mit "DELETE" im Bestätigungsfeld.',
      400
    );
  }

  const userId = auth.user.id;
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) {
    console.error("ACCOUNT DELETE ERROR", error.status ?? "unknown");
    return jsonError("Konto konnte nicht gelöscht werden.", 500);
  }

  try {
    await auth.supabase.auth.signOut();
  } catch {
    // Session wird clientseitig zusätzlich beendet.
  }

  console.info("ACCOUNT DELETED", { userId });
  return Response.json({ ok: true, deleted: true });
}
