import {
  getMissionAuth,
  getMissionDetail,
  jsonError,
} from "@/lib/missions/server";
import { missionIdSchema } from "@/lib/missions/schemas";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getMissionAuth();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!missionIdSchema.safeParse(id).success) {
    return jsonError("Ungültige Mission.", 400);
  }

  const detail = await getMissionDetail(auth.supabase, id, auth.user.id);
  if (!detail) {
    return jsonError("Mission nicht gefunden.", 404);
  }

  return Response.json(detail);
}
