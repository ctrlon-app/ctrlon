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

  let schedulerTriggered = false;
  const schedulerUrl = process.env.CTRLON_SCHEDULER_URL;
  const workerSecret = process.env.CTRLON_WORKER_SECRET;
  if (schedulerUrl && workerSecret) {
    try {
      const response = await fetch(schedulerUrl, {
        method: "POST",
        headers: { authorization: "Bearer " + workerSecret, "content-type": "application/json" },
        body: JSON.stringify({ jobId: job.id }),
        signal: AbortSignal.timeout(5_000),
        cache: "no-store",
      });
      schedulerTriggered = response.status === 202;
      if (!schedulerTriggered) console.warn("mission_scheduler_trigger_failed", { jobId: job.id, status: response.status });
    } catch {
      console.warn("mission_scheduler_trigger_unavailable", { jobId: job.id });
    }
  }

  return NextResponse.json({ status: "queued", jobId: job.id, schedulerTriggered }, { status: 202 });
}