import {
  getAdminClient,
  getMissionAuth,
  getMissionDetail,
  jsonError,
  writeAuditEvent,
} from "@/lib/missions/server";
import { missionIdSchema } from "@/lib/missions/schemas";
import type { MissionDetail } from "@/lib/missions/rows";

function stepOutputText(output: unknown): string {
  if (!output || typeof output !== "object") return "";
  const text = (output as { text?: unknown }).text;
  return typeof text === "string" ? text : "";
}

function buildMarkdown(detail: MissionDetail): string {
  const { mission, steps, approvals, evaluations, auditEvents } = detail;
  const lines: string[] = [];
  lines.push(`# Mission: ${mission.goal}`, "");
  lines.push(`- Status: ${mission.status}`);
  lines.push(`- Aufgabentyp: ${mission.task_type}`);
  lines.push(`- Kostenmodus: ${mission.cost_mode}`);
  lines.push(`- Planversion: ${mission.active_plan_version}`);
  lines.push(`- Erstellt: ${mission.created_at}`);
  lines.push(`- Aktualisiert: ${mission.updated_at}`, "");

  lines.push("## Plan & Schritte", "");
  const activeSteps = steps.filter(
    (step) => step.plan_version === mission.active_plan_version
  );
  for (const step of activeSteps) {
    lines.push(
      `### ${step.step_order}. ${step.title}`,
      "",
      `- Aktion: ${step.action_type}`,
      `- Risiko: ${step.risk_level}`,
      `- Status: ${step.status}`,
      `- Modell: ${step.model_slug ?? "—"}`,
      `- Versuche: ${step.attempt_count}`
    );
    if (step.output_json) {
      const text = stepOutputText(step.output_json);
      lines.push("", "**Ergebnis:**", "", text || "```json\n" + JSON.stringify(step.output_json, null, 2) + "\n```");
    }
    if (step.error_json) {
      lines.push("", "**Fehler:**", "", "```json\n" + JSON.stringify(step.error_json, null, 2) + "\n```");
    }
    lines.push("");
  }

  lines.push("## Freigaben", "");
  if (approvals.length === 0) lines.push("Keine Freigaben.", "");
  for (const approval of approvals) {
    lines.push(
      `- ${approval.action_type} · ${approval.status} · Risiko ${approval.risk_level} · ${approval.reason}`
    );
  }
  lines.push("");

  lines.push("## Auswertungen", "");
  if (evaluations.length === 0) lines.push("Keine Auswertungen.", "");
  for (const evaluation of evaluations) {
    lines.push(
      `- ${evaluation.created_at}: bestanden=${evaluation.passed_checks}, Bewertung=${evaluation.user_rating ?? "—"}${evaluation.correction_notes ? `, Hinweis: ${evaluation.correction_notes}` : ""}`
    );
  }
  lines.push("");

  lines.push("## Audit-Ereignisse", "");
  for (const event of auditEvents) {
    lines.push(`- ${event.created_at} · ${event.actor} · ${event.event_type}`);
  }
  lines.push("");
  return lines.join("\n");
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getMissionAuth();
  if (!auth.ok) return auth.response;

  const { id } = await params;
  if (!missionIdSchema.safeParse(id).success) {
    return jsonError("Ungültige Mission.", 400);
  }

  const url = new URL(request.url);
  const format = (url.searchParams.get("format") ?? "markdown").toLowerCase();
  if (!["markdown", "md", "json"].includes(format)) {
    return jsonError("Ungültiges Exportformat. Erlaubt: markdown oder json.", 400);
  }

  const detail = await getMissionDetail(auth.supabase, id, auth.user.id);
  if (!detail) {
    return jsonError("Mission nicht gefunden.", 404);
  }

  const admin = getAdminClient();
  if (admin) {
    await writeAuditEvent(admin, {
      userId: auth.user.id,
      missionId: id,
      actor: "user",
      eventType: "mission.exported",
      payload: { format: format === "json" ? "json" : "markdown" },
    });
  }

  if (format === "json") {
    return new Response(
      JSON.stringify(
        {
          exported_at: new Date().toISOString(),
          mission: detail.mission,
          steps: detail.steps,
          approvals: detail.approvals,
          evaluations: detail.evaluations,
          audit_events: detail.auditEvents,
        },
        null,
        2
      ),
      {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="mission-${id}.json"`,
        },
      }
    );
  }

  return new Response(buildMarkdown(detail), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="mission-${id}.md"`,
    },
  });
}
