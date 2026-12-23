import { createKnowledgeSchema } from "@/lib/ai/schemas";
import type { KnowledgeItem } from "@/lib/optimizer/knowledge";
import { searchKnowledge } from "@/lib/optimizer/knowledge";
import {
  getAdminClient,
  getAuth,
  jsonError,
  writeAuditEvent,
} from "@/lib/server/core";
import {
  checkRateLimit,
  isMissingTableError,
  MIGRATION_REQUIRED_MESSAGE,
  mutationRateLimit,
  readJsonBody,
} from "@/lib/server/route-utils";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;

export async function GET(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const includeInactive = url.searchParams.get("include_inactive") === "true";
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
    .from("knowledge_items")
    .select("*")
    .eq("user_id", auth.user.id)
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (!includeInactive) {
    query = query.eq("is_active", true);
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("KNOWLEDGE LIST ERROR", error.code ?? "unknown");
    return jsonError("Wissen konnte nicht geladen werden.", 500);
  }

  const items = (data ?? []) as KnowledgeItem[];

  if (q.length > 0) {
    return Response.json({
      results: searchKnowledge(items, q, { limit: Math.min(limit, 20) }),
    });
  }

  return Response.json({ items });
}

export async function POST(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) return jsonError("Wissen ist derzeit nicht verfügbar.", 503);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = createKnowledgeSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe deine Eingaben.", 400);
  }

  const data = parsed.data;

  if (data.mission_id) {
    const { data: mission, error: missionError } = await auth.supabase
      .from("missions")
      .select("id")
      .eq("id", data.mission_id)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (missionError || !mission) {
      return jsonError("Verknüpfte Mission nicht gefunden.", 400);
    }
  }

  const { data: inserted, error } = await auth.supabase
    .from("knowledge_items")
    .insert({
      user_id: auth.user.id,
      kind: data.kind,
      title: data.title,
      content: data.content,
      source_url: data.source_url ?? null,
      tags: data.tags,
      mission_id: data.mission_id ?? null,
    })
    .select("*")
    .single();

  if (error || !inserted) {
    if (isMissingTableError(error)) {
      return jsonError(MIGRATION_REQUIRED_MESSAGE, 503);
    }
    console.error("KNOWLEDGE CREATE ERROR", error?.code ?? "unknown");
    return jsonError("Wissenseintrag konnte nicht gespeichert werden.", 500);
  }

  await writeAuditEvent(admin, {
    userId: auth.user.id,
    actor: "user",
    eventType: "knowledge.created",
    payload: {
      knowledge_id: (inserted as KnowledgeItem).id,
      kind: data.kind,
      mission_id: data.mission_id ?? null,
    },
  });

  return Response.json({ item: inserted }, { status: 201 });
}
