import { NextResponse } from "next/server";
import { createRateLimiter } from "@/lib/rate-limit";
import { getMissionAuth, jsonError } from "@/lib/missions/server";
import { z } from "zod";

const createMissionSchema = z.object({
  goal: z.string().trim().min(3).max(4000),
  task_type: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/).optional().default("general"),
  cost_mode: z.enum(["free_only", "byok_only", "user_approved_paid"]).optional().default("free_only"),
});

export async function GET(request: Request) {
  try {
    const auth = await getMissionAuth();
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const limit = searchParams.get("limit") ? Number(searchParams.get("limit")) : 10;
    const status = searchParams.get("status");

    const supabase = auth.supabase;
    const userId = auth.user.id;

    let query = supabase.from("missions").select("*").eq("user_id", userId);

    if (status) {
      query = query.eq("status", status);
    }

    const { data, error } = await query.order("created_at", { ascending: false }).limit(limit);

    if (error) throw error;

    return NextResponse.json({ missions: data });
  } catch (e) {
    console.error("MISSIONS GET ERROR", e);
    return jsonError("Missionendaten konnten nicht geladen werden.", 500);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const result = createMissionSchema.safeParse(body);

    if (!result.success) {
      return jsonError("Ungültige Eingaben.", 400, { extra: { issues: result.error.issues } });
    }

    const auth = await getMissionAuth();
    if (!auth.ok) return auth.response;

    const supabase = auth.supabase;
    const userId = auth.user.id;

    const { data, error } = await supabase.from("missions").insert({
      goal: result.data.goal,
      task_type: result.data.task_type,
      cost_mode: result.data.cost_mode,
      status: "draft" as const,
      user_id: userId,
    }).select().single();

    if (error) {
      console.error("MISSION CREATE ERROR", error.code ?? error.message);
      return jsonError("Mission konnte nicht erstellt werden.", 500);
    }

    // Audit-Event schreiben
    await supabase.from("audit_events").insert({
      user_id: userId,
      mission_id: data.id,
      actor: "user",
      event_type: "mission_created",
      payload_json: { goal: result.data.goal, cost_mode: result.data.cost_mode },
    });

    return NextResponse.json({ mission: data, ok: true });
  } catch (e) {
    console.error("MISSION POST ERROR", e);
    return jsonError("Interner Fehler.", 500);
  }
}
