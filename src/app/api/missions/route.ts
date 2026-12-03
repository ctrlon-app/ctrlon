import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const createMissionSchema = z.object({
  title: z.string().trim().min(1).max(180),
  goal: z.string().trim().min(1).max(12000),
  autonomyLevel: z.enum(["manual", "supervised", "autonomous"]).default("supervised"),
});

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("missions")
    .select("id,title,goal,status,autonomy_level,created_at,updated_at,completed_at")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: "Missionen konnten nicht geladen werden." }, { status: 500 });
  }
  return NextResponse.json({ missions: data ?? [] });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  const parsed = createMissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Bitte gib einen Titel und ein konkretes Ziel ein." }, { status: 400 });
  }

  const { data: mission, error } = await supabase
    .from("missions")
    .insert({
      user_id: user.id,
      title: parsed.data.title,
      goal: parsed.data.goal,
      autonomy_level: parsed.data.autonomyLevel,
      status: "draft",
    })
    .select("id,title,goal,status,autonomy_level,created_at,updated_at")
    .single();

  if (error || !mission) {
    return NextResponse.json({ error: "Mission konnte nicht angelegt werden." }, { status: 500 });
  }

  const steps = [
    { position: 0, title: "Understand", description: "Ziel, Kontext und Erfolgskriterien präzisieren." },
    { position: 1, title: "Strategize", description: "Einen geeigneten Lösungsweg und benötigte Fähigkeiten festlegen." },
    { position: 2, title: "Orchestrate", description: "Freigegebene Agenten, Modelle und Werkzeuge koordinieren." },
    { position: 3, title: "Verify", description: "Das Ergebnis anhand der Erfolgskriterien überprüfen." },
  ];

  const { error: stepsError } = await supabase
    .from("mission_steps")
    .insert(steps.map((step) => ({ ...step, mission_id: mission.id })));

  const { error: eventError } = await supabase
    .from("mission_events")
    .insert({
      mission_id: mission.id,
      user_id: user.id,
      event_type: "mission.created",
      payload: { title: mission.title, autonomy_level: mission.autonomy_level },
    });

  if (stepsError || eventError) {
    // The mission itself remains saved; report the partial setup instead of claiming full success.
    return NextResponse.json({
      mission,
      warning: "Die Mission wurde gespeichert, aber ihre Startstruktur oder das Ereignisprotokoll ist unvollständig.",
    }, { status: 201 });
  }

  return NextResponse.json({ mission }, { status: 201 });
}