"use client";

import { FormEvent, useEffect, useState } from "react";

type Agent = { id: string; name: string; role: string; description: string; capabilities: string[]; status: string };
type Workflow = { id: string; name: string; description: string; status: string; definition: { version?: number; steps?: unknown[] } };

export function AgentConsole() {
  const [items, setItems] = useState<Agent[]>([]);
  const [name, setName] = useState("");
  const [role, setRole] = useState("researcher");
  const [description, setDescription] = useState("");
  const [capabilities, setCapabilities] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function fetchAgents() {
    const response = await fetch("/api/agents", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Agenten konnten nicht geladen werden.");
    return data.agents ?? [];
  }
  async function load() {
    setItems(await fetchAgents());
  }
  useEffect(() => {
    let active = true;

    void fetchAgents()
      .then((agents) => {
        if (active) setItems(agents);
      })
      .catch((caught: unknown) => {
        if (active) setMessage(caught instanceof Error ? caught.message : "Ladefehler.");
      });

    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/agents", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, role, description, capabilities: capabilities.split(",").map((v) => v.trim()).filter(Boolean) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Agent konnte nicht gespeichert werden.");
      setName(""); setDescription(""); setCapabilities(""); setMessage("Agent gespeichert."); await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Speichern fehlgeschlagen."); }
    finally { setBusy(false); }
  }

  return <div className="grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
    <form onSubmit={submit} className="ctrlon-panel h-fit rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-6">
      <h2 className="text-xl font-semibold">Agent registrieren</h2>
      <label className="mt-5 block text-sm text-violet-100/80">Name</label>
      <input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white" placeholder="z. B. Research Agent" />
      <label className="mt-4 block text-sm text-violet-100/80">Rolle</label>
      <select value={role} onChange={(e) => setRole(e.target.value)} className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white">
        <option value="planner">Planner</option><option value="researcher">Researcher</option><option value="executor">Executor</option><option value="reviewer">Reviewer</option><option value="coordinator">Coordinator</option><option value="custom">Custom</option>
      </select>
      <label className="mt-4 block text-sm text-violet-100/80">Aufgabe</label>
      <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white" placeholder="Wofür ist dieser Agent zuständig?" />
      <label className="mt-4 block text-sm text-violet-100/80">Fähigkeiten (kommagetrennt)</label>
      <input value={capabilities} onChange={(e) => setCapabilities(e.target.value)} className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white" placeholder="Webrecherche, Analyse, Zusammenfassung" />
      {message && <p role="status" className="mt-4 text-sm text-violet-200">{message}</p>}
      <button disabled={busy} className="mt-5 w-full rounded-xl bg-violet-500 px-4 py-3 font-semibold text-white disabled:opacity-60">{busy ? "Speichert …" : "Agent speichern"}</button>
    </form>
    <section><h2 className="text-xl font-semibold">Agentenregister</h2><p className="mt-2 text-sm text-violet-100/50">Eigene Agenten und ihre Rollen. Ausführung und Modellzuweisung folgen als separater Schritt.</p>
      <div className="mt-5 space-y-3">{items.length === 0 ? <div className="ctrlon-panel rounded-2xl border border-dashed border-violet-300/20 p-8 text-sm text-violet-100/50">Noch keine Agenten registriert.</div> : items.map((item) => <article key={item.id} className="ctrlon-panel rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-5"><div className="flex justify-between gap-3"><h3 className="font-semibold">{item.name}</h3><span className="text-xs text-violet-300">{item.role}</span></div><p className="mt-2 text-sm text-violet-100/60">{item.description || "Keine Beschreibung hinterlegt."}</p><p className="mt-3 text-xs text-violet-100/40">{item.capabilities.join(" · ") || "Keine Fähigkeiten hinterlegt"}</p></article>)}</div>
    </section>
  </div>;
}

export function WorkflowConsole() {
  const [items, setItems] = useState<Workflow[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function fetchWorkflows() {
    const response = await fetch("/api/workflows", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Workflows konnten nicht geladen werden.");
    return data.workflows ?? [];
  }
  async function load() {
    setItems(await fetchWorkflows());
  }
  useEffect(() => {
    let active = true;

    void fetchWorkflows()
      .then((workflows) => {
        if (active) setItems(workflows);
      })
      .catch((caught: unknown) => {
        if (active) setMessage(caught instanceof Error ? caught.message : "Ladefehler.");
      });

    return () => {
      active = false;
    };
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/workflows", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, description }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Workflow konnte nicht gespeichert werden.");
      setName(""); setDescription(""); setMessage("Workflow-Entwurf gespeichert."); await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Speichern fehlgeschlagen."); }
    finally { setBusy(false); }
  }
  return <div className="grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
    <form onSubmit={submit} className="ctrlon-panel h-fit rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-6"><h2 className="text-xl font-semibold">Workflow anlegen</h2>
      <label className="mt-5 block text-sm text-violet-100/80">Name</label><input required maxLength={140} value={name} onChange={(e) => setName(e.target.value)} className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white" placeholder="z. B. Wöchentlicher Marktbericht" />
      <label className="mt-4 block text-sm text-violet-100/80">Beschreibung</label><textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white" placeholder="Welchen wiederkehrenden Ablauf soll der Workflow abbilden?" />
      {message && <p role="status" className="mt-4 text-sm text-violet-200">{message}</p>}<button disabled={busy} className="mt-5 w-full rounded-xl bg-violet-500 px-4 py-3 font-semibold text-white disabled:opacity-60">{busy ? "Speichert …" : "Workflow speichern"}</button>
    </form>
    <section><h2 className="text-xl font-semibold">Workflow-Bibliothek</h2><p className="mt-2 text-sm text-violet-100/50">Versionierte Workflow-Definitionen. Die Ausführungsengine und Trigger werden anschließend angebunden.</p>
      <div className="mt-5 space-y-3">{items.length === 0 ? <div className="ctrlon-panel rounded-2xl border border-dashed border-violet-300/20 p-8 text-sm text-violet-100/50">Noch keine Workflows gespeichert.</div> : items.map((item) => <article key={item.id} className="ctrlon-panel rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-5"><div className="flex justify-between gap-3"><h3 className="font-semibold">{item.name}</h3><span className="text-xs text-violet-300">{item.status}</span></div><p className="mt-2 text-sm text-violet-100/60">{item.description || "Keine Beschreibung hinterlegt."}</p><p className="mt-3 text-xs text-violet-100/40">Version {item.definition.version ?? 1} · {item.definition.steps?.length ?? 0} Schritte</p></article>)}</div>
    </section>
  </div>;
}
