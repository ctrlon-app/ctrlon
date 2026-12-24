import {
  checkMissionMutationRateLimit,
  getAdminClient,
  getMissionAuth,
  jsonError,
  writeAuditEvent,
} from "@/lib/missions/server";
import { createMissionSchema } from "@/lib/missions/schemas";
import { MISSION_STATUSES, type MissionStatus } from "@/lib/missions/types";
import { resolveEffectiveCostMode } from "@/lib/ai/pricing";

const DEFAULT_LIST_LIMIT = 20;
const MAX_LIST_LIMIT = 50;

export async function GET(request: Request) {
  const auth = await getMissionAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const limitParam = url.searchParams.get("limit");
  let limit = DEFAULT_LIST_LIMIT;
  if (limitParam !== null) {
    const parsedLimit = Number(limitParam);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
      return jsonError("Ungültiger limit-Parameter.", 400);
    }
    limit = Math.min(parsedLimit, MAX_LIST_LIMIT);
  }

  const offsetParam = url.searchParams.get("offset");
  let offset = 0;
  if (offsetParam !== null) {
    const parsedOffset = Number(offsetParam);
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0) {
      return jsonError("Ungültiger offset-Parameter.", 400);
    }
    offset = parsedOffset;
  }

  const statusParam = url.searchParams.get("status");
  let status: MissionStatus | null = null;
  if (statusParam !== null && statusParam !== "") {
    if (!MISSION_STATUSES.includes(statusParam as MissionStatus)) {
      return jsonError("Ungültiger status-Parameter.", 400);
    }
    status = statusParam as MissionStatus;
  }

  const rawQuery = (url.searchParams.get("q") ?? "").trim();
  if (rawQuery.length > 120) {
    return jsonError("Suchbegriff ist zu lang.", 400);
  }
  // PostgREST-Filterzeichen entfernen, damit der Filterausdruck nicht bricht.
  const safeQuery = rawQuery.replace(/[%_,()*:\\]/g, " ").replace(/\s+/g, " ").trim();

  let query = auth.supabase
    .from("missions")
    .select(
      "id, goal, task_type, status, cost_mode, active_plan_version, created_at, updated_at",
      { count: "exact" }
    )
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (status) {
    query = query.eq("status", status);
  }
  if (safeQuery.length > 0) {
    query = query.or(
      `goal.ilike.%${safeQuery}%,task_type.ilike.%${safeQuery}%`
    );
  }

  const { data, error, count } = await query;
  if (error) {
    console.error("MISSIONS LIST ERROR", error.code ?? "unknown");
    return jsonError("Missionen konnten nicht geladen werden.", 500);
  }

  return Response.json({
    missions: data ?? [],
    total: count ?? (data?.length ?? 0),
    limit,
    offset,
  });
}

export async function POST(request: Request) {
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

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Ungültige Anfrage.", 400);
  }

  const parsed = createMissionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  const { goal, task_type, cost_mode } = parsed.data;
  const effectiveCostMode = resolveEffectiveCostMode(cost_mode, process.env);
  if (effectiveCostMode !== cost_mode) {
    return jsonError(
      `Der gewählte Kostenmodus ist serverseitig auf "${effectiveCostMode}" begrenzt.`,
      422
    );
  }

  const { data: mission, error } = await auth.supabase
    .from("missions")
    .insert({
      user_id: auth.user.id,
      // Legacy production schema still requires a short title.
      // Keep the full instruction in goal and derive a display title safely.
      title: goal.trim().replace(/\\s+/g, " ").slice(0, 180),
      goal,
      task_type,
      cost_mode,
      status: "draft",
      context_json: {},
    })
    .select()
    .single();

  if (error || !mission) {
    console.error("MISSION CREATE ERROR", error?.code ?? "unknown");
    return jsonError("Mission konnte nicht erstellt werden.", 500);
  }

  const auditOk = await writeAuditEvent(admin, {
    userId: auth.user.id,
    missionId: mission.id,
    actor: "user",
    eventType: "mission.created",
    payload: {
      status: "draft",
      cost_mode,
      task_type,
    },
  });

  if (!auditOk) {
    // Rollback, damit keine unprotokollierte Mission zurückbleibt.
    const { error: rollbackError } = await admin
      .from("missions")
      .delete()
      .eq("id", mission.id)
      .eq("user_id", auth.user.id);
    if (rollbackError) {
      console.error("MISSION ROLLBACK ERROR", rollbackError.code ?? "unknown");
    }
    return jsonError("Mission konnte nicht protokolliert werden.", 500);
  }

  return Response.json({ mission }, { status: 201 });
}
