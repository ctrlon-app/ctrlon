import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const { id } = await context.params;
  const { data: job, error } = await supabase.rpc("enqueue_mission_job", { p_mission_id: id });
  if (error || !job) {
    const message = error?.message ?? "";
    if (message.includes("mission_not_found")) return NextResponse.json({ error: "Mission nicht gefunden." }, { status: 404 });
    if (message.includes("mission_not_ready")) return NextResponse.json({ error: "Die Mission muss zuerst geplant werden." }, { status: 409 });
    if (message.includes("mission_not_retryable")) return NextResponse.json({ error: "Diese fehlgeschlagene Mission kann nicht automatisch erneut gestartet werden." }, { status: 409 });
    return NextResponse.json({ error: "Die Mission konnte nicht in die Ausführungswarteschlange aufgenommen werden." }, { status: 500 });
  }

  return NextResponse.json({ status: "queued", jobId: job.id });
}
