"use client";

import { FormEvent, useEffect, useState } from "react";

type Mission = {
  id: string;
  title: string;
  goal: string;
  status: string;
  autonomy_level: string;
  created_at: string;
  execution_job?: { status: string; available_at: string; attempt_count: number; last_error_code?: string | null; last_error_at?: string | null; retryable: boolean } | null;
  result?: { artifactType?: string; title?: string; executiveSummary?: string; reportMarkdown?: string; keyFindings?: string[]; sourceUrls?: string[]; limitations?: string[]; generatedAt?: string; sourceCount?: number; verificationNotice?: string; html?: string; model?: string | null; generationMode?: "model" | "template_fallback"; generationWarning?: string | null; verification?: { schemaValid: boolean; scriptsExecuted: boolean; notice?: string } } | null;
  input_context?: { planning?: { success_criteria?: string[]; model?: string } };
  mission_steps?: Array<{
    id: string;
    position: number;
    title: string;
    description: string;
    status: string;
    input?: { kind?: "research" | "analysis" | "draft"; expected_output?: string };
    verification?: { method?: string; status?: string; summary?: string; findings?: Array<{ claim: string; assessment: string; evidence: string; sourceUrls: string[] }>; limitations?: string[]; independent_verification?: boolean; last_error?: string; last_error_message?: string; retryable?: boolean };
    output?: { research?: {
      provider: string;
      query: string;
      creditsUsed: number;
      results: Array<{ title: string; url: string; excerpt: string; score: number | null; publishedAt: string | null; sourceContentIsUnverified: boolean }>;
    }; execution?: { kind: "analysis" | "draft"; content: string; keyPoints?: string[]; limitations?: string[]; model?: string } };
  }>;
};

const statusLabel: Record<string, string> = {
  draft: "Entwurf", planning: "Planung", ready: "Bereit", running: "Läuft", queued: "Warteschlange",
  paused: "Pausiert", completed: "Abgeschlossen", partial: "Teilweise erledigt",
  failed: "Fehlgeschlagen", cancelled: "Abgebrochen", pending: "Offen", blocked: "Blockiert", skipped: "Übersprungen",
};

export default function MissionConsole() {
  const [missions, setMissions] = useState<Mission[]>([]);
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [autonomyLevel, setAutonomyLevel] = useState("supervised");
  const [outputType, setOutputType] = useState<"website" | "mission">("mission");
  const [busy, setBusy] = useState(false);
  const [planningId, setPlanningId] = useState<string | null>(null);
  const [buildingId, setBuildingId] = useState<string | null>(null);
  const [researchStepId, setResearchStepId] = useState<string | null>(null);
  const [verifyingStepId, setVerifyingStepId] = useState<string | null>(null);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function fetchMissions() {
    const response = await fetch("/api/missions", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Missionen konnten nicht geladen werden.");
    return data.missions ?? [];
  }

  async function load() {
    setMissions(await fetchMissions());
  }
  async function buildWebsite(missionId: string) {
    setBuildingId(missionId);
    setError("");
    setNotice("CTRLON erstellt die Website und prüft das Seitenmodell. Das Ergebnis wird anschließend im Projekt gespeichert.");
    try {
      const response = await fetch(`/api/missions/${missionId}/build`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Die Website konnte nicht erstellt werden.");
      setNotice(`Website erstellt und gespeichert mit ${data.result?.model ?? "dem kostenlosen Modell"}.`);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Die Website konnte nicht erstellt werden.");
      await load();
    } finally {
      setBuildingId(null);
    }
  }

  function downloadWebsite(result: NonNullable<Mission["result"]>) {
    if (!result.html) return;
    const blob = new Blob([result.html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = (result.title || "ctrlon-website").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".html";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function createPlan(missionId: string): Promise<boolean> {
    setPlanningId(missionId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/missions/${missionId}/plan`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Der Missionsplan konnte nicht erstellt werden.");
      setNotice(data.warning ?? `Plan erstellt: ${data.stepsCreated} Arbeitsschritte mit dem Modell ${data.model}.`);
      await load();
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Der Missionsplan konnte nicht erstellt werden.");
      return false;
    } finally {
      setPlanningId(null);
    }
  }
  async function runResearch(missionId: string, stepId: string) {
    setResearchStepId(stepId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/missions/${missionId}/research`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stepId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Die Recherche konnte nicht abgeschlossen werden.");
      setNotice(data.warning ?? `Recherche gespeichert: ${data.research?.results?.length ?? 0} Quellen, ${data.research?.creditsUsed ?? 0} Tavily-Credits.`);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Die Recherche konnte nicht abgeschlossen werden.");
    } finally {
      setResearchStepId(null);
    }
  }
  async function verifyResearch(missionId: string, stepId: string) {
    setVerifyingStepId(stepId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/missions/${missionId}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stepId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Die Quellenprüfung konnte nicht abgeschlossen werden.");
      setNotice(data.warning ?? "Modellgestützte Quellenprüfung gespeichert. Das Ergebnis ist keine unabhängige Faktenprüfung.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Die Quellenprüfung konnte nicht abgeschlossen werden.");
    } finally {
      setVerifyingStepId(null);
    }
  }

  async function executeMission(missionId: string) {
    setExecutingId(missionId);
    setError("");
    setNotice("Mission wird in die Hintergrundwarteschlange aufgenommen. Sie läuft unabhängig davon weiter, ob diese Seite geöffnet bleibt.");
    try {
      const response = await fetch(`/api/missions/${missionId}/queue`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Die Mission konnte nicht eingereiht werden.");
      setNotice(data.schedulerTriggered
        ? "Mission eingereiht. Der Worker wurde direkt angestoßen und speichert jeden Fortschritt."
        : "Mission dauerhaft eingereiht. Der direkte Worker-Aufruf war nicht verfügbar; der geplante Hintergrundlauf übernimmt die Mission automatisch.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Die Mission konnte nicht gestartet werden.");
      await load();
    } finally {
      setExecutingId(null);
    }
  }

  useEffect(() => {
    let active = true;

    void fetchMissions()
      .then((items) => {
        if (active) setMissions(items);
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : "Ladefehler.");
      });

    return () => {
      active = false;
    };
  }, []);

  const hasActiveMissions = missions.some((mission) =>
    mission.execution_job?.status === "queued" ||
    mission.execution_job?.status === "running"
  );

  function missionDisplayStatus(mission: Mission): string {
    if (mission.execution_job?.status === "queued") return "queued";
    if (mission.execution_job?.status === "running") return "running";
    return mission.status;
  }

  useEffect(() => {
    if (!hasActiveMissions) return;
    const interval = window.setInterval(() => {
      void fetchMissions()
        .then(setMissions)
        .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Status konnte nicht aktualisiert werden."));
    }, 5000);
    return () => window.clearInterval(interval);
  }, [hasActiveMissions]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    let missionId: string | null = null;
    try {
      const response = await fetch("/api/missions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, goal, autonomyLevel }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Projekt konnte nicht angelegt werden.");
      missionId = data.mission?.id;
      if (!missionId) throw new Error("Projekt wurde angelegt, aber die Projekt-ID fehlt.");
      setTitle("");
      setGoal("");
      setNotice(outputType === "website" ? "Projekt angelegt. CTRLON erstellt jetzt die Website …" : "Mission angelegt. CTRLON erstellt jetzt den Arbeitsplan …");
      await load();
      if (outputType === "website") {
        await buildWebsite(missionId);
      } else {
        const planned = await createPlan(missionId);
        if (planned) await executeMission(missionId);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Das Projekt konnte nicht erstellt werden.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mission-console grid min-w-0 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <form onSubmit={submit} className="ctrlon-panel h-fit rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-300/70">CTRLON STUDIO</p>
        <h2 className="mt-2 text-xl font-semibold">Welches Ziel soll CTRLON bearbeiten?</h2>
        <label className="mt-6 block text-sm text-violet-100/80">Projektname</label>
        <input required maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)}
          placeholder="z. B. Wettbewerbsanalyse, Marktübersicht, Prozessoptimierung"
          className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white outline-none focus:border-violet-400" />
        <label className="mt-4 block text-sm text-violet-100/80">Ziel und Kontext</label>
        <textarea required maxLength={12000} rows={6} value={goal} onChange={(event) => setGoal(event.target.value)}
          placeholder="Beschreibe den Auftrag, den Kontext und das gewünschte Ergebnis. CTRLON erstellt einen Arbeitsplan und bearbeitet die Aufgabe."
          className="mt-2 w-full resize-y rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white outline-none focus:border-violet-400" />
        <label className="mt-4 block text-sm text-violet-100/80">Was soll CTRLON liefern?</label>
        <select value={outputType} onChange={(event) => setOutputType(event.target.value as "website" | "mission")}
          className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white">
          <option value="mission">Aufgabe recherchieren, analysieren und ausführen</option>
          <option value="website">Website mit Vorschau erstellen</option>
        </select>
        <label className="mt-4 block text-sm text-violet-100/80">Autonomie</label>
        <select value={autonomyLevel} onChange={(event) => setAutonomyLevel(event.target.value)}
          className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white">
          <option value="manual">Manuell: vor jedem Schritt anhalten</option>
          <option value="supervised">Begleitet: Freigaben bei kritischen Aktionen</option>
          <option value="autonomous">Autonom: nur innerhalb freigegebener Grenzen</option>
        </select>
        <p className="mt-2 text-xs leading-relaxed text-violet-100/45">{outputType === "website" ? "CTRLON erstellt eine Vorschau und eine herunterladbare HTML-Datei. Die Erstellung nutzt ausschließlich ein als kostenlos ausgewiesenes Modell." : "CTRLON erstellt einen Arbeitsplan mit Recherche-, Analyse- und Entwurfsschritten und reiht die Mission zur serverseitigen Ausführung ein."}</p>
        {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
        {notice && <p role="status" className="mt-4 text-sm text-emerald-300">{notice}</p>}
        <button disabled={busy} className="mt-5 w-full rounded-xl bg-violet-500 px-4 py-3 font-semibold text-white hover:bg-violet-400 disabled:opacity-60">
          {busy ? (outputType === "website" ? "Website wird erstellt …" : "Mission wird vorbereitet …") : (outputType === "website" ? "Website mit CTRLON erstellen" : "Mission mit CTRLON starten")}
        </button>
      </form>

      <section>
        <div className="flex items-end justify-between">
          <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-300/70">PROJEKTE</p>
            <h2 className="mt-2 text-xl font-semibold">Deine Ergebnisse</h2></div>
          <span className="text-sm text-violet-100/50">{missions.length} gespeichert</span>
        </div>
        <div className="mt-7 space-y-6">
          {missions.length === 0 ? (
            <div className="ctrlon-panel rounded-2xl border border-dashed border-violet-300/20 p-8 text-sm text-violet-100/50">Noch keine Mission vorhanden. Beschreibe links deinen Auftrag und CTRLON plant die Bearbeitung.</div>
          ) : missions.map((mission) => (
            <article key={mission.id} className="ctrlon-panel rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{mission.title}</h3>
                <span className="rounded-full border border-violet-300/20 px-3 py-1 text-xs text-violet-200">{statusLabel[missionDisplayStatus(mission)] ?? missionDisplayStatus(mission)}</span>
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-violet-100/60">{mission.goal}</p>
              {mission.input_context?.planning?.success_criteria?.length ? <div className="mt-4 rounded-xl border border-violet-300/15 bg-[#090619]/70 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-violet-300/70">Erfolgskriterien</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-violet-100/70">
                  {mission.input_context.planning.success_criteria.map((criterion, index) => <li key={index}>{criterion}</li>)}
                </ul>
              </div> : null}
              {mission.mission_steps?.length ? <div className="mt-4 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-violet-300/70">Arbeitsplan · {mission.mission_steps.length} Schritte</p>
                {mission.mission_steps.slice().sort((a, b) => a.position - b.position).map((step) => <div key={step.id} className="rounded-xl border border-violet-300/10 bg-[#090619]/60 p-3">
                  <div className="flex items-center justify-between gap-3"><p className="text-sm font-medium text-violet-50">{step.position + 1}. {step.title}</p><span className="text-xs text-violet-300/60">{statusLabel[step.status] ?? step.status}</span></div>
                  <p className="mt-1 text-sm text-violet-100/55">{step.description}</p>
                  {step.input?.expected_output ? <p className="mt-2 text-xs text-violet-100/40">Erwartetes Ergebnis: {step.input.expected_output}</p> : null}
                  {step.output?.execution ? <div className="mt-3 rounded-lg border border-violet-300/15 bg-[#090619] p-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-violet-300/70">{step.output.execution.kind === "draft" ? "Erstellter Entwurf" : "Analyseergebnis"}</p>
                    <div className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-violet-100/75">{step.output.execution.content}</div>
                    {step.output.execution.keyPoints?.length ? <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-violet-100/60">{step.output.execution.keyPoints.map((point, index) => <li key={index}>{point}</li>)}</ul> : null}
                    {step.output.execution.limitations?.length ? <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-amber-200/70">{step.output.execution.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul> : null}
                  </div> : null}
                  {step.verification?.method ? <p className="mt-1 text-xs text-violet-100/40">Prüfung: {step.verification.method}</p> : null}
                  {step.verification?.last_error_message ? <p role="status" className="mt-2 rounded-lg border border-rose-300/15 bg-rose-300/5 p-3 text-xs leading-5 text-rose-100/75">Letzter Ausführungsfehler: {step.verification.last_error_message}</p> : null}
                  {step.output?.research ? <div className="mt-3 space-y-2 border-t border-violet-300/10 pt-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-violet-300/70">Recherche · {step.output.research.results.length} Quellen</p>
                    {step.output.research.results.map((result, index) => <div key={result.url + index} className="text-sm">
                      <a href={result.url} target="_blank" rel="noreferrer" className="font-medium text-violet-200 underline decoration-violet-300/30 underline-offset-2 hover:text-white">{result.title}</a>
                      <p className="mt-1 text-xs leading-relaxed text-violet-100/50">{result.excerpt}</p>
                      {result.publishedAt ? <p className="mt-1 text-[11px] text-violet-100/35">Veröffentlicht: {result.publishedAt}</p> : null}
                    </div>)}
                    <p className="text-[11px] text-amber-200/70">Quelleninhalte sind ungeprüft. Vor einer Ergebnisfreigabe ist eine unabhängige Prüfung erforderlich.</p>
                  </div> : null}
                  {step.verification?.status === "model_reviewed" ? <div className="mt-3 rounded-lg border border-emerald-300/15 bg-emerald-300/5 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-200">Modellgestützte Vorprüfung</p>
                    <p className="mt-2 text-sm text-violet-100/70">{step.verification.summary}</p>
                    {step.verification.findings?.map((finding, index) => <div key={index} className="mt-3 border-t border-violet-300/10 pt-2">
                      <p className="text-sm font-medium text-violet-50">{finding.claim}</p>
                      <p className="mt-1 text-xs text-violet-200/70">{finding.assessment.replaceAll("_", " ")} · {finding.evidence}</p>
                      {finding.sourceUrls.map((url) => <a key={url} href={url} target="_blank" rel="noreferrer" className="mt-1 block break-all text-[11px] text-violet-300 underline">{url}</a>)}
                    </div>)}
                    {step.verification.limitations?.length ? <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-amber-200/70">{step.verification.limitations.map((limitation, index) => <li key={index}>{limitation}</li>)}</ul> : null}
                    <p className="mt-3 text-[11px] text-amber-200/70">Keine unabhängige Faktenprüfung. Aussagen und Originalquellen müssen vor einer externen Verwendung weiterhin geprüft werden.</p>
                  </div> : null}
                  {!mission.execution_job || (mission.execution_job.status !== "queued" && mission.execution_job.status !== "running") ? (step.input?.kind ?? "research") === "research" && !step.output?.research && (step.status === "pending" || step.status === "ready" || step.status === "running") ? <button type="button" onClick={() => void runResearch(mission.id, step.id)} disabled={researchStepId === step.id} className="mt-3 rounded-lg border border-violet-300/20 px-3 py-2 text-xs font-medium text-violet-200 hover:bg-violet-300/10 disabled:opacity-60">
                    {researchStepId === step.id ? "Recherche läuft …" : step.status === "running" ? "Laufende Recherche prüfen / wiederaufnehmen" : "Recherche für Schritt starten"}
                  </button> : null : null}
                  {!mission.execution_job || (mission.execution_job.status !== "queued" && mission.execution_job.status !== "running") ? step.output?.research && step.verification?.status !== "model_reviewed" ? <button type="button" onClick={() => void verifyResearch(mission.id, step.id)} disabled={verifyingStepId === step.id} className="mt-3 rounded-lg border border-emerald-300/20 px-3 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-300/10 disabled:opacity-60">
                    {verifyingStepId === step.id ? "Quellen werden geprüft …" : "Quellenprüfung starten"}
                  </button> : null : null}
                </div>)}
              </div> : null}
              {mission.result?.artifactType === "website" && mission.result.html ? <div className="mt-5 overflow-hidden rounded-xl border border-violet-300/20 bg-white">
                <div className="flex items-center justify-between bg-[#100b20] px-4 py-3 text-xs text-violet-100/70">
                  <span>{mission.result.generationMode === "template_fallback" ? "STARTVORLAGE · LIVE VORSCHAU" : "LIVE WEBSITE PREVIEW"}</span>
                  <span>{mission.result.model ?? "CTRLON TEMPLATE"}</span>
                </div>
                <iframe title={mission.result.title ?? mission.title} srcDoc={mission.result.html} sandbox="" className="h-[620px] w-full bg-white" />
                <div className="flex flex-wrap items-center justify-between gap-3 bg-[#100b20] p-4">
                  <span className="text-xs text-violet-100/50">{mission.result.verification?.notice ?? "Seitenmodell geprüft · Skripte nicht ausgeführt"}</span>
                  <button type="button" onClick={() => downloadWebsite(mission.result!)} className="rounded-lg bg-violet-500 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-400">HTML herunterladen</button>
                </div>
                {mission.result.generationMode === "template_fallback" ? <p className="border-t border-violet-300/10 bg-amber-300/5 px-4 py-3 text-xs text-amber-100/80">CTRLON hat eine Startvorlage erstellt, weil gerade kein verwertbares kostenloses KI-Modell verfügbar war. Bitte Inhalte, Kontaktdaten und Aussagen vor Veröffentlichung ergänzen und prüfen.</p> : null}
              </div> : null}
              {mission.status === "draft" && !mission.mission_steps?.length ? <button type="button" onClick={() => void buildWebsite(mission.id)} disabled={buildingId === mission.id} className="mt-4 w-full rounded-xl bg-violet-500 px-4 py-3 text-sm font-semibold text-white hover:bg-violet-400 disabled:opacity-60">
                {buildingId === mission.id ? "Website wird gebaut …" : "Website erstellen"}
              </button> : null}
              {mission.status === "draft" && !mission.mission_steps?.length ? <button type="button" onClick={() => void createPlan(mission.id)} disabled={planningId === mission.id} className="mt-4 rounded-xl bg-violet-500 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-400 disabled:opacity-60">
                {planningId === mission.id ? "Plan wird erstellt …" : "Arbeitsplan erstellen"}
              </button> : null}
              {(mission.status === "ready" || mission.status === "running" || (mission.status === "failed" && mission.execution_job?.retryable)) && mission.mission_steps?.length ? <button type="button" onClick={() => void executeMission(mission.id)} disabled={executingId === mission.id || mission.execution_job?.status === "queued" || mission.execution_job?.status === "running"} className="mt-4 w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-400 disabled:opacity-60">
                {executingId === mission.id ? "Wird eingereiht …" : mission.execution_job?.status === "queued" ? "Wartet auf nächsten Arbeitsschritt" : mission.execution_job?.status === "running" ? "Wird gerade ausgeführt" : mission.status === "failed" && mission.execution_job?.retryable ? "Erneut versuchen" : mission.status === "running" ? "Hintergrundausführung starten" : "Im Hintergrund ausführen"}
              </button> : null}
              {mission.execution_job?.status === "queued" ? <div className="mt-2 rounded-lg border border-amber-300/15 bg-amber-300/5 p-3 text-xs text-amber-100/80"><p>Wartet auf Wiederaufnahme. Der nächste Versuch ist für {new Date(mission.execution_job.available_at).toLocaleTimeString("de-DE")} geplant.</p><p className="mt-1">Versuch {mission.execution_job.attempt_count}{mission.execution_job.last_error_code ? " · letzter Fehler: " + mission.execution_job.last_error_code : ""}. Der Browser kann geschlossen werden.</p></div> : null}
              {mission.execution_job?.status === "running" ? <p className="mt-2 text-xs text-emerald-200/70">Ein Worker bearbeitet gerade den nächsten Schritt. Der Browser kann geschlossen werden.</p> : null}
              {mission.result ? <div className="mt-5 rounded-xl border border-emerald-300/20 bg-emerald-300/5 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-200">Abschlussbericht</p>
                <h4 className="mt-2 text-lg font-semibold text-white">{mission.result.title}</h4>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-violet-100/75">{mission.result.executiveSummary}</p>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-violet-100/70">{(mission.result.keyFindings ?? []).map((item, index) => <li key={index}>{item}</li>)}</ul>
                <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-violet-100/45">
                  <span>{mission.result.sourceCount} Quellen</span>
                  <span>{mission.result.generatedAt ? new Date(mission.result.generatedAt).toLocaleString("de-DE") : "Ergebnis gespeichert"}</span>
                </div>
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-medium text-violet-200">Vollständigen Bericht anzeigen</summary>
                  <pre className="mt-3 whitespace-pre-wrap font-sans text-sm leading-relaxed text-violet-100/75">{mission.result.reportMarkdown}</pre>
                </details>
                {(mission.result.sourceUrls ?? []).length ? <div className="mt-4 border-t border-violet-300/10 pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-violet-300/70">Verwendete Quellen</p>
                  <ol className="mt-2 list-decimal space-y-1 pl-5">{(mission.result.sourceUrls ?? []).map((url) => <li key={url} className="break-all text-xs"><a href={url} target="_blank" rel="noreferrer" className="text-violet-300 underline">{url}</a></li>)}</ol>
                </div> : null}
                <p className="mt-3 text-[11px] text-amber-200/70">{mission.result.verificationNotice}</p>
              </div> : null}
              <div className="mt-4 flex gap-4 text-xs text-violet-100/40">
                <span>Autonomie: {mission.autonomy_level}</span>
                <span>{new Date(mission.created_at).toLocaleDateString("de-DE")}</span>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
