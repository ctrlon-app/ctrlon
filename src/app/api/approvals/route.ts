import { getMissionAuth, jsonError } from "@/lib/missions/server";

const APPROVAL_STATUSES = [
  "pending",
  "approved",
  "denied",
  "expired",
] as const;

type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export async function GET(request: Request) {
  const auth = await getMissionAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const statusParam = url.searchParams.get("status") ?? "pending";
  if (
    statusParam !== "all" &&
    !APPROVAL_STATUSES.includes(statusParam as ApprovalStatus)
  ) {
    return jsonError("Ungültiger status-Parameter.", 400);
  }

  const limitParam = url.searchParams.get("limit");
  let limit = DEFAULT_LIMIT;
  if (limitParam !== null) {
    const parsedLimit = Number(limitParam);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
      return jsonError("Ungültiger limit-Parameter.", 400);
    }
    limit = Math.min(parsedLimit, MAX_LIMIT);
  }

  let query = auth.supabase
    .from("approvals")
    .select(
      "id, user_id, mission_id, step_id, action_type, risk_level, reason, estimated_cost_eur, status, decided_at, expires_at, created_at"
    )
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (statusParam !== "all") {
    query = query.eq("status", statusParam);
  }

  const { data, error } = await query;
  if (error) {
    console.error("APPROVALS LIST ERROR", error.code ?? "unknown");
    return jsonError("Freigaben konnten nicht geladen werden.", 500);
  }

  return Response.json({ approvals: data ?? [] });
}
