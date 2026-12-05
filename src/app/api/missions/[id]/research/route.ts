import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ResearchProviderError, searchTavily } from "@/lib/research/tavily";

const requestSchema = z.object({
  stepId: z.string().uuid(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const { id: missionId } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Ungültiger Arbeitsschritt." }, { status: 400 });

  const { data: mission, error: missionError } = await supabase
    .from("missions")
    .select("id,title,goal,status")
    .eq("id", missionId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (missionError || !mission) return NextResponse.json({ error: "Mission nicht gefunden." }, { status: 404 });
  if (mission.status !== "ready" && mission.status !== "running") {
    return NextResponse.json({ error: "Die Mission muss zuerst geplant und freigegeben sein." }, { status: 409 });
  }

  const { data: step, error: stepError } = await supabase
    .from("mission_steps")
    .select("id,title,description,status,output")
    .eq("id", parsed.data.stepId)
    .eq("mission_id", mission.id)
    .maybeSingle();
  if (stepError || !step) return NextResponse.json({ error: "Arbeitsschritt nicht gefunden." }, { status: 404 });
  if (step.status !== "pending" && step.status !== "ready") {
    return NextResponse.json({ error: "Nur offene Arbeitsschritte können recherchiert werden." }, { status: 409 });
  }
  if (step.output && typeof step.output === "object" && "research" in step.output) {
    return NextResponse.json({ error: "Für diesen Arbeitsschritt liegen bereits Rechercheergebnisse vor." }, { status: 409 });
  }

  const { count, error: countError } = await supabase
    .from("mission_events")
    .select("id", { count: "exact", head: true })
    .eq("mission_id", mission.id)
    .eq("event_type", "research.search.completed");
  if (countError) return NextResponse.json({ error: "Das Recherchebudget konnte nicht geprüft werden." }, { status: 500 });
  if ((count ?? 0) >= 10) {
    return NextResponse.json({
      error: "Diese Mission hat ihr internes Limit von zehn einfachen Suchanfragen erreicht.",
      code: "mission_research_limit_reached",
    }, { status: 429 });
  }

  const query = [mission.title, step.title, step.description, mission.goal.slice(0, 180)]
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);

  try {
    const research = await searchTavily(query);
    const previousOutput = step.output && typeof step.output === "object"
      ? step.output as Record<string, unknown>
      : {};
    const { error: updateError } = await supabase
      .from("mission_steps")
      .update({
        status: "ready",
        output: { ...previousOutput, research },
        verification: {
          status: "pending",
          method: "Quellenzugriff, Aktualität und Aussagen müssen vor Abschluss unabhängig geprüft werden.",
        },
      })
      .eq("id", step.id)
      .eq("mission_id", mission.id);

    if (updateError) return NextResponse.json({ error: "Die Recherche wurde ausgeführt, konnte aber nicht an der Mission gespeichert werden." }, { status: 500 });

    const { error: eventError } = await supabase.from("mission_events").insert({
      mission_id: mission.id,
      user_id: user.id,
      event_type: "research.search.completed",
      payload: {
        provider: research.provider,
        query: research.query,
        result_count: research.results.length,
        credits_used: research.creditsUsed,
        step_id: step.id,
      },
    });

    return NextResponse.json({
      research,
      warning: eventError ? "Ergebnisse gespeichert; das Ereignisprotokoll konnte nicht ergänzt werden." : undefined,
    }, { status: 200 });
  } catch (caught) {
    if (caught instanceof ResearchProviderError) {
      return NextResponse.json({ error: caught.message, code: caught.code }, { status: caught.status });
    }
    return NextResponse.json({ error: "Die Recherche konnte nicht abgeschlossen werden." }, { status: 502 });
  }
}
