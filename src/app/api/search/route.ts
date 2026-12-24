import { getAuth, jsonError } from "@/lib/server/core";
import { isMissingTableError } from "@/lib/server/route-utils";

export async function GET(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const rawQuery = (url.searchParams.get("q") ?? "").trim();
  if (rawQuery.length < 2) {
    return jsonError("Der Suchbegriff muss mindestens 2 Zeichen lang sein.", 400);
  }
  if (rawQuery.length > 100) {
    return jsonError("Der Suchbegriff ist zu lang.", 400);
  }
  const query = rawQuery.replace(/[%_,()*:\\\\]/g, " ").replace(/\\s+/g, " ").trim();
  if (query.length < 2) {
    return jsonError("Der Suchbegriff enthält keine verwertbaren Zeichen.", 400);
  }
  const pattern = `%${query}%`;
  const limit = 8;

  const [missionsRes, knowledgeRes, memoryRes, agentsRes, templatesRes] =
    await Promise.all([
      auth.supabase
        .from("missions")
        .select("id, goal, status, task_type, created_at")
        .eq("user_id", auth.user.id)
        .or(`goal.ilike.${pattern},task_type.ilike.${pattern}`)
        .order("created_at", { ascending: false })
        .limit(limit),
      auth.supabase
        .from("knowledge_items")
        .select("id, kind, title, content, updated_at")
        .eq("user_id", auth.user.id)
        .or(`title.ilike.${pattern},content.ilike.${pattern}`)
        .order("updated_at", { ascending: false })
        .limit(limit),
      auth.supabase
        .from("mission_memory")
        .select("id, title, task_type, version, updated_at")
        .eq("user_id", auth.user.id)
        .ilike("title", pattern)
        .order("updated_at", { ascending: false })
        .limit(limit),
      auth.supabase
        .from("agents")
        .select("id, key, name, description, role, version")
        .eq("user_id", auth.user.id)
        .or(`name.ilike.${pattern},description.ilike.${pattern},role.ilike.${pattern}`)
        .order("updated_at", { ascending: false })
        .limit(limit),
      auth.supabase
        .from("mission_templates")
        .select("id, name, description, task_type, updated_at")
        .eq("user_id", auth.user.id)
        .or(`name.ilike.${pattern},description.ilike.${pattern}`)
        .order("updated_at", { ascending: false })
        .limit(limit),
    ]);

  const collect = <T>(
    result: { data: unknown; error: { code?: string | null } | null },
    label: string
  ): T[] => {
    if (result.error) {
      if (!isMissingTableError(result.error)) {
        console.error("SEARCH QUERY ERROR", label, result.error.code ?? "unknown");
      }
      return [];
    }
    return (result.data ?? []) as T[];
  };

  const missions = collect<{
    id: string;
    goal: string;
    status: string;
    task_type: string;
    created_at: string;
  }>(missionsRes, "missions");

  const knowledge = collect<{
    id: string;
    kind: string;
    title: string;
    content: string;
    updated_at: string;
  }>(knowledgeRes, "knowledge").map((item) => ({
    id: item.id,
    kind: item.kind,
    title: item.title,
    snippet: item.content.slice(0, 180),
    updated_at: item.updated_at,
  }));

  return Response.json({
    query,
    groups: {
      missions,
      knowledge,
      memory: collect(memoryRes, "memory"),
      agents: collect(agentsRes, "agents"),
      templates: collect(templatesRes, "templates"),
    },
    counts: {
      missions: missions.length,
      knowledge: knowledge.length,
      memory: collect(memoryRes, "memory").length,
      agents: collect(agentsRes, "agents").length,
      templates: collect(templatesRes, "templates").length,
    },
    knowledge_items: knowledge,
  });
}
