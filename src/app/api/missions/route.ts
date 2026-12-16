import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase";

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
    .select("id,title,goal,status,autonomy_level,input_context,created_at,updated_at,completed_at,result,mission_steps(id,position,title,description,status,input,output,verification)")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: "Missionen konnten nicht geladen werden." }, { status: 500 });
  }
  const missionIds = (data ?? []).map((mission) => mission.id);
  const admin = supabaseAdmin();
  const { data: jobs } = missionIds.length
    ? await admin.from("mission_jobs")
        .select("mission_id,status,available_at,attempt_count,last_error_code,last_error_at,updated_at")
        .eq("user_id", user.id)
        .in("mission_id", missionIds)
        .order("updated_at", { ascending: false })
    : { data: [] };

  const latestJobByMission = new Map<string, NonNullable<typeof jobs>[number]>();
  for (const job of jobs ?? []) {
    if (!latestJobByMission.has(job.mission_id)) latestJobByMission.set(job.mission_id, job);
  }
  const missions = (data ?? []).map((mission) => ({
    ...mission,
    execution_job: latestJobByMission.get(mission.id) ?? null,
  }));
  return NextResponse.json({ missions });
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

  const { error: eventError } = await supabase
    .from("mission_events")
    .insert({
      mission_id: mission.id,
      user_id: user.id,
      event_type: "mission.created",
      payload: { title: mission.title, autonomy_level: mission.autonomy_level },
    });

  if (eventError) {
    // The mission itself remains saved; report the partial setup instead of claiming full success.
    return NextResponse.json({
      mission,
      warning: "Die Mission wurde gespeichert, aber das Ereignisprotokoll ist unvollständig.",
    }, { status: 201 });
  }

  return NextResponse.json({ mission }, { status: 201 });
}