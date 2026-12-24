"use client";

import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";

interface KnowledgeItem {
  id: string;
  kind: string;
  title: string;
  content: string;
  source_url: string | null;
  tags: string[] | null;
  version: number;
  is_active: boolean;
  updated_at: string;
}

interface KnowledgeSearchResult {
  id: string;
  title: string;
  kind: string;
  score: number;
  snippet: string;
  source_url: string | null;
}

interface MemoryRow {
  id: string;
  task_type: string;
  title: string;
  version: number;
  plan_template_json: Record<string, unknown>;
  preferences_json: Record<string, unknown>;
  confidence: number | string;
  source_mission_ids: string[] | null;
  is_active: boolean;
  updated_at: string;
}

const KIND_LABELS: Record<string, string> = {
  document: "Dokument",
  note: "Notiz",
  source: "Quelle",
  memory: "Memory",
};

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("de-DE", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function memorySteps(memory: MemoryRow): string[] {
  const steps = (memory.plan_template_json as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) return [];
  return steps
    .map((step) =>
      step && typeof step === "object" && "title" in step
        ? String((step as { title?: unknown }).title ?? "")
        : ""
    )
    .filter((title) => title.length > 0);
}

export default function KnowledgePage() {
  const [tab, setTab] = useState<"knowledge" | "memory">("knowledge");
  const [items, setItems] = useState<KnowledgeItem[]>([]);
  const [results, setResults] = useState<KnowledgeSearchResult[] | null>(null);
  const [query, setQuery] = useState("");
  const [memories, setMemories] = useState<MemoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [kind, setKind] = useState("note");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [tags, setTags] = useState("");

  const loadKnowledge = useCallback(async (search?: string) => {
    setError(null);
    try {
      const url =
        search && search.trim().length > 0
          ? `/api/knowledge?include_inactive=true&q=${encodeURIComponent(search.trim())}`
          : "/api/knowledge?include_inactive=true";
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Wissen konnte nicht geladen werden."
        );
      }
      if (search && search.trim().length > 0) {
        setResults(payload.results ?? []);
      } else {
        setItems(payload.items ?? []);
        setResults(null);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Wissen konnte nicht geladen werden."
      );
    }
  }, []);

  const loadMemories = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/memory?include_inactive=true", {
        headers: { Accept: "application/json" },
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Mission Memory konnte nicht geladen werden."
        );
      }
      setMemories(payload.memories ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Mission Memory konnte nicht geladen werden."
      );
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      await Promise.all([loadKnowledge(), loadMemories()]);
      if (active) setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, [loadKnowledge, loadMemories]);

  function resetForm() {
    setEditingId(null);
    setKind("note");
    setTitle("");
    setContent("");
    setSourceUrl("");
    setTags("");
  }

  function startEdit(item: KnowledgeItem) {
    setEditingId(item.id);
    setKind(item.kind);
    setTitle(item.title);
    setContent(item.content);
    setSourceUrl(item.source_url ?? "");
    setTags((item.tags ?? []).join(", "));
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save");
    setError(null);
    try {
      const body = {
        kind,
        title: title.trim(),
        content: content.trim(),
        source_url: sourceUrl.trim() || null,
        tags: tags
          .split(",")
          .map((tag) => tag.trim())
          .filter((tag) => tag.length > 0),
      };
      const res = await fetch(
        editingId ? `/api/knowledge/${editingId}` : "/api/knowledge",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Wissenseintrag konnte nicht gespeichert werden."
        );
      }
      resetForm();
      await loadKnowledge();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Wissenseintrag konnte nicht gespeichert werden."
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleToggle(item: KnowledgeItem) {
    setBusy(`toggle-${item.id}`);
    setError(null);
    try {
      const res = await fetch(`/api/knowledge/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !item.is_active }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Status konnte nicht geändert werden."
        );
      }
      await loadKnowledge();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Status konnte nicht geändert werden."
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete(item: KnowledgeItem) {
    if (!window.confirm(`"${item.title}" wirklich löschen?`)) return;
    setBusy(`delete-${item.id}`);
    setError(null);
    try {
      const res = await fetch(`/api/knowledge/${item.id}`, {
        method: "DELETE",
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Wissenseintrag konnte nicht gelöscht werden."
        );
      }
      if (editingId === item.id) resetForm();
      await loadKnowledge();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Wissenseintrag konnte nicht gelöscht werden."
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleSearch(event: React.FormEvent) {
    event.preventDefault();
    await loadKnowledge(query);
  }

  async function handleFileImport(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const allowed = [".txt", ".md", ".markdown"];
    const lowerName = file.name.toLowerCase();
    if (!allowed.some((ext) => lowerName.endsWith(ext))) {
      setError("Bitte wähle eine .txt- oder .md-Datei aus.");
      return;
    }
    if (file.size > 200 * 1024) {
      setError("Die Datei ist zu groß (maximal 200 KB).");
      return;
    }
    try {
      const text = await file.text();
      if (text.trim().length === 0) {
        setError("Die Datei enthält keinen Text.");
        return;
      }
      setError(null);
      setKind("document");
      setTitle(file.name.replace(/\.(txt|md|markdown)$/i, "").slice(0, 240));
      setContent(text.slice(0, 100000));
    } catch {
      setError("Die Datei konnte nicht gelesen werden.");
    }
  }

  async function handleToggleMemory(memory: MemoryRow) {
    setBusy(`memory-${memory.id}`);
    setError(null);
    try {
      const res = await fetch(`/api/memory/${memory.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !memory.is_active }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Memory-Eintrag konnte nicht aktualisiert werden."
        );
      }
      await loadMemories();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Memory-Eintrag konnte nicht aktualisiert werden."
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#0B0820] px-6 pb-16 text-white">
      <div className="pointer-events-none absolute left-1/2 top-[-160px] h-[700px] w-[1000px] -translate-x-1/2 rounded-full bg-violet-600/50 blur-[140px]" />
      <div className="pointer-events-none absolute right-[-180px] top-1/3 h-[600px] w-[600px] rounded-full bg-fuchsia-600/25 blur-[140px]" />
      <div className="pointer-events-none absolute left-[-180px] top-2/3 h-[600px] w-[600px] rounded-full bg-indigo-600/30 blur-[140px]" />

      <AppHeader />

      <section className="relative z-10 mx-auto w-full max-w-6xl">
        <div className="mb-8">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
            Gedächtnis
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Dein{" "}
            <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
              Wissen
            </span>
          </h1>
          <p className="mt-2 text-sm text-white/60">
            Eigene Quellen und aus Missionen gelernte Abläufe – nachvollziehbar
            und jederzeit korrigierbar.
          </p>
        </div>

        <div className="mb-6 flex gap-2">
          <button
            type="button"
            onClick={() => setTab("knowledge")}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
              tab === "knowledge"
                ? "bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white"
                : "border border-violet-300/20 bg-white/5 text-violet-200"
            }`}
          >
            Wissensquellen
          </button>
          <button
            type="button"
            onClick={() => setTab("memory")}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
              tab === "memory"
                ? "bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white"
                : "border border-violet-300/20 bg-white/5 text-violet-200"
            }`}
          >
            Mission Memory
          </button>
        </div>

        {error ? (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300"
          >
            {error}
          </div>
        ) : null}

        {tab === "knowledge" ? (
          <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
              <h2 className="mb-4 text-lg font-semibold">
                {editingId ? "Eintrag bearbeiten" : "Neuer Eintrag"}
              </h2>
              <form onSubmit={handleSave} className="space-y-3">
                <div className="rounded-xl border border-violet-300/15 bg-white/5 p-3">
                  <label
                    htmlFor="knowledge-file-import"
                    className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70"
                  >
                    Datei importieren (.txt, .md)
                  </label>
                  <input
                    id="knowledge-file-import"
                    type="file"
                    accept=".txt,.md,.markdown,text/plain,text/markdown"
                    onChange={handleFileImport}
                    className="w-full text-xs text-white/70 file:mr-3 file:rounded-lg file:border-0 file:bg-violet-500/30 file:px-3 file:py-1.5 file:text-xs file:text-violet-100"
                  />
                  <p className="mt-1 text-[11px] text-white/40">
                    Der Inhalt wird lokal eingelesen und in das Formular
                    übernommen – gespeichert wird erst beim Absenden.
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                    Art
                  </label>
                  <select
                    value={kind}
                    onChange={(e) => setKind(e.target.value)}
                    className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                  >
                    <option value="note" className="bg-[#0F0A26]">
                      Notiz
                    </option>
                    <option value="document" className="bg-[#0F0A26]">
                      Dokument
                    </option>
                    <option value="source" className="bg-[#0F0A26]">
                      Quelle
                    </option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                    Titel
                  </label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                    Inhalt
                  </label>
                  <textarea
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    rows={6}
                    className="w-full resize-y rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                    Quell-URL (optional)
                  </label>
                  <input
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://…"
                    className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                    Tags (kommagetrennt)
                  </label>
                  <input
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={busy !== null || !title.trim() || !content.trim()}
                    className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
                  >
                    {busy === "save"
                      ? "Speichert…"
                      : editingId
                        ? "Änderungen speichern"
                        : "Eintrag speichern"}
                  </button>
                  {editingId ? (
                    <button
                      type="button"
                      onClick={resetForm}
                      className="rounded-xl border border-violet-300/20 bg-white/5 px-4 py-2.5 text-sm text-violet-200"
                    >
                      Abbrechen
                    </button>
                  ) : null}
                </div>
              </form>
            </section>

            <div className="space-y-6">
              <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                <form onSubmit={handleSearch} className="mb-4 flex gap-2">
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Wissen durchsuchen …"
                    className="flex-1 rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                  />
                  <button
                    type="submit"
                    className="rounded-xl border border-violet-300/20 bg-white/5 px-4 py-2 text-sm text-violet-200"
                  >
                    Suchen
                  </button>
                </form>

                {loading ? (
                  <p className="text-sm text-white/50">Wissen wird geladen …</p>
                ) : results ? (
                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-sm text-white/60">
                        {results.length} Treffer für „{query}“
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          loadKnowledge();
                        }}
                        className="text-xs text-violet-300 underline"
                      >
                        Suche zurücksetzen
                      </button>
                    </div>
                    {results.length === 0 ? (
                      <p className="text-sm text-white/50">
                        Keine passenden Einträge gefunden.
                      </p>
                    ) : (
                      <ul className="space-y-3">
                        {results.map((result) => (
                          <li
                            key={result.id}
                            className="rounded-xl border border-violet-300/10 bg-white/5 p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-medium">{result.title}</p>
                              <span className="text-xs text-white/40">
                                {KIND_LABELS[result.kind] ?? result.kind}
                              </span>
                            </div>
                            <p className="mt-1 text-sm text-white/60">
                              {result.snippet}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : items.length === 0 ? (
                  <p className="text-sm text-white/50">
                    Noch keine Wissensquellen gespeichert.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {items.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-xl border border-violet-300/10 bg-white/5 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium">{item.title}</p>
                            <p className="mt-1 text-xs text-white/40">
                              {KIND_LABELS[item.kind] ?? item.kind} · Version{" "}
                              {item.version} · {formatDateTime(item.updated_at)}
                              {item.is_active ? "" : " · Deaktiviert"}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => startEdit(item)}
                              className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1 text-xs text-violet-200"
                            >
                              Bearbeiten
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggle(item)}
                              disabled={busy !== null}
                              className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1 text-xs text-violet-200 disabled:opacity-40"
                            >
                              {item.is_active ? "Deaktivieren" : "Aktivieren"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              disabled={busy !== null}
                              className="rounded-lg border border-rose-300/30 bg-rose-500/10 px-3 py-1 text-xs text-rose-200 disabled:opacity-40"
                            >
                              Löschen
                            </button>
                          </div>
                        </div>
                        <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-white/60">
                          {item.content}
                        </p>
                        {(item.tags ?? []).length > 0 ? (
                          <p className="mt-2 text-xs text-white/40">
                            Tags: {(item.tags ?? []).join(", ")}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        ) : (
          <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
            <h2 className="mb-4 text-lg font-semibold">Mission Memory</h2>
            <p className="mb-4 text-sm text-white/50">
              Erfolgreiche Missionen erzeugen wiederverwendbare Abläufe.
              Einträge sind versioniert und können deaktiviert werden.
            </p>
            {loading ? (
              <p className="text-sm text-white/50">Memory wird geladen …</p>
            ) : memories.length === 0 ? (
              <p className="text-sm text-white/50">
                Noch keine Memory-Einträge vorhanden. Schließe eine Mission
                erfolgreich ab, um Erfahrungen zu speichern.
              </p>
            ) : (
              <ul className="space-y-3">
                {memories.map((memory) => {
                  const steps = memorySteps(memory);
                  return (
                    <li
                      key={memory.id}
                      className={`rounded-xl border p-4 ${
                        memory.is_active
                          ? "border-violet-300/15 bg-white/5"
                          : "border-white/10 bg-white/[0.02] opacity-70"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium">{memory.title}</p>
                          <p className="mt-1 text-xs text-white/40">
                            Aufgabentyp: {memory.task_type} · Version{" "}
                            {memory.version} · Konfidenz{" "}
                            {Number(memory.confidence).toFixed(2)} ·{" "}
                            {memory.is_active ? "Aktiv" : "Deaktiviert"}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleMemory(memory)}
                          disabled={busy !== null}
                          className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1 text-xs text-violet-200 disabled:opacity-40"
                        >
                          {memory.is_active ? "Deaktivieren" : "Aktivieren"}
                        </button>
                      </div>
                      {steps.length > 0 ? (
                        <p className="mt-2 text-xs text-white/50">
                          Schritte: {steps.join(" → ")}
                        </p>
                      ) : null}
                      <p className="mt-1 text-[11px] text-white/30">
                        Aktualisiert: {formatDateTime(memory.updated_at)}
                        {memory.source_mission_ids &&
                        memory.source_mission_ids.length > 0
                          ? ` · aus ${memory.source_mission_ids.length} Mission(en)`
                          : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </section>
    </main>
  );
}
