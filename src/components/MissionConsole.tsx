"use client";

import { FormEvent, useEffect, useState } from "react";

type Mission = {
  id: string;
  title: string;
  goal: string;
  status: string;
  autonomy_level: string;
  created_at: string;
};

const statusLabel: Record<string, string> = {
  draft: "Entwurf", planning: "Planung", ready: "Bereit", running: "Läuft",
  paused: "Pausiert", completed: "Abgeschlossen", partial: "Teilweise erledigt",
  failed: "Fehlgeschlagen", cancelled: "Abgebrochen",
};

export default function MissionConsole() {
  const [missions, setMissions] = useState<Mission[]>([]);
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [autonomyLevel, setAutonomyLevel] = useState("supervised");
  const [busy, setBusy] = useState(false);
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/missions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, goal, autonomyLevel }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Mission konnte nicht erstellt werden.");
      setTitle("");
      setGoal("");
      setNotice(data.warning ?? "Mission angelegt. Die Planung und Ausführung werden als nächster Engine-Schritt ergänzt.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Mission konnte nicht erstellt werden.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <form onSubmit={submit} className="ctrlon-panel h-fit rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-300/70">Neue Mission</p>
        <h2 className="mt-2 text-xl font-semibold">Was soll CTRLON erreichen?</h2>
        <label className="mt-6 block text-sm text-violet-100/80">Titel</label>
        <input required maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)}
          placeholder="z. B. Wettbewerbsanalyse erstellen"
          className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white outline-none focus:border-violet-400" />
        <label className="mt-4 block text-sm text-violet-100/80">Ziel und Kontext</label>
        <textarea required maxLength={12000} rows={6} value={goal} onChange={(event) => setGoal(event.target.value)}
          placeholder="Beschreibe das gewünschte Ergebnis, relevante Rahmenbedingungen und vorhandene Informationen."
          className="mt-2 w-full resize-y rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white outline-none focus:border-violet-400" />
        <label className="mt-4 block text-sm text-violet-100/80">Autonomie</label>
        <select value={autonomyLevel} onChange={(event) => setAutonomyLevel(event.target.value)}
          className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white">
          <option value="manual">Manuell: vor jedem Schritt anhalten</option>
          <option value="supervised">Begleitet: Freigaben bei kritischen Aktionen</option>
          <option value="autonomous">Autonom: nur innerhalb freigegebener Grenzen</option>
        </select>
        <p className="mt-2 text-xs leading-relaxed text-violet-100/45">Die Einstellung dokumentiert die gewünschte Autonomie. Externe Aktionen und kostenpflichtige Nutzung sind in dieser Ausbaustufe noch nicht ausführbar.</p>
        {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
        {notice && <p role="status" className="mt-4 text-sm text-emerald-300">{notice}</p>}
        <button disabled={busy} className="mt-5 w-full rounded-xl bg-violet-500 px-4 py-3 font-semibold text-white hover:bg-violet-400 disabled:opacity-60">
          {busy ? "Wird angelegt …" : "Mission anlegen"}
        </button>
      </form>

      <section>
        <div className="flex items-end justify-between">
          <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-300/70">Mission Memory</p>
            <h2 className="mt-2 text-xl font-semibold">Deine Missionen</h2></div>
          <span className="text-sm text-violet-100/50">{missions.length} gespeichert</span>
        </div>
        <div className="mt-5 space-y-3">
          {missions.length === 0 ? (
            <div className="ctrlon-panel rounded-2xl border border-dashed border-violet-300/20 p-8 text-sm text-violet-100/50">Noch keine Mission angelegt. Starte links mit einem konkreten Ziel.</div>
          ) : missions.map((mission) => (
            <article key={mission.id} className="ctrlon-panel rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{mission.title}</h3>
                <span className="rounded-full border border-violet-300/20 px-3 py-1 text-xs text-violet-200">{statusLabel[mission.status] ?? mission.status}</span>
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-violet-100/60">{mission.goal}</p>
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
