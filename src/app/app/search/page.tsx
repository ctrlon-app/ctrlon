"use client";

import Link from "next/link";
import { useState } from "react";
import AppHeader from "@/components/AppHeader";

interface SearchResponse {
  query: string;
  groups: {
    missions: Array<{ id: string; goal: string; status: string; task_type: string; created_at: string }>;
    knowledge: Array<{ id: string; kind: string; title: string; snippet: string; updated_at: string }>;
    memory: Array<{ id: string; title: string; task_type: string; version: number; updated_at: string }>;
    agents: Array<{ id: string; key: string; name: string; description: string; role: string; version?: number }>;
    templates: Array<{ id: string; name: string; description: string; task_type: string; updated_at: string }>;
  };
}

export default function SearchPage() {
  const [query, setQuery] = useState("");
  const [data, setData] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSearch(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setError("Bitte gib mindestens 2 Zeichen ein.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
        headers: { Accept: "application/json" },
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string" ? payload.error : "Suche fehlgeschlagen."
        );
      }
      setData(payload as SearchResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Suche fehlgeschlagen.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  const total = data
    ? data.groups.missions.length +
      data.groups.knowledge.length +
      data.groups.memory.length +
      data.groups.agents.length +
      data.groups.templates.length
    : 0;

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#0B0820] px-6 pb-16 text-white">
      <div className="pointer-events-none absolute left-1/2 top-[-160px] h-[700px] w-[1000px] -translate-x-1/2 rounded-full bg-violet-600/50 blur-[140px]" />
      <div className="pointer-events-none absolute right-[-180px] top-1/3 h-[600px] w-[600px] rounded-full bg-fuchsia-600/25 blur-[140px]" />
      <div className="pointer-events-none absolute left-[-180px] top-2/3 h-[600px] w-[600px] rounded-full bg-indigo-600/30 blur-[140px]" />

      <AppHeader />

      <section className="relative z-10 mx-auto w-full max-w-5xl">
        <div className="mb-8">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
            Durchsuchen
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Plattform{" "}
            <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
              durchsuchen
            </span>
          </h1>
          <p className="mt-2 text-sm text-white/60">
            Missionen, Wissen, Memory, Agenten und Vorlagen an einem Ort.
          </p>
        </div>

        <form onSubmit={handleSearch} className="mb-6 flex flex-col gap-2 sm:flex-row">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Suchbegriff eingeben …"
            aria-label="Suchbegriff"
            maxLength={100}
            className="flex-1 rounded-xl border border-violet-300/20 bg-white/5 px-4 py-2.5 text-sm text-white outline-none placeholder:text-white/30 focus:border-violet-400"
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
          >
            {loading ? "Sucht…" : "Suchen"}
          </button>
        </form>

        {error ? (
          <div role="alert" className="mb-6 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </div>
        ) : null}

        {data ? (
          <div className="space-y-6">
            <p className="text-sm text-white/60">
              {total} Treffer für „{data.query}“.
            </p>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-3 text-lg font-semibold">Missionen ({data.groups.missions.length})</h2>
              {data.groups.missions.length === 0 ? (
                <p className="text-sm text-white/50">Keine Treffer.</p>
              ) : (
                <ul className="space-y-2">
                  {data.groups.missions.map((mission) => (
                    <li key={mission.id} className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                      <Link href="/app/missions" className="font-medium hover:text-violet-200">
                        {mission.goal}
                      </Link>
                      <p className="mt-1 text-xs text-white/50">{mission.status} · {mission.task_type}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-3 text-lg font-semibold">Wissen ({data.groups.knowledge.length})</h2>
              {data.groups.knowledge.length === 0 ? (
                <p className="text-sm text-white/50">Keine Treffer.</p>
              ) : (
                <ul className="space-y-2">
                  {data.groups.knowledge.map((item) => (
                    <li key={item.id} className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                      <Link href="/app/knowledge" className="font-medium hover:text-violet-200">
                        {item.title}
                      </Link>
                      <p className="mt-1 line-clamp-2 text-xs text-white/60">{item.snippet}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="grid gap-6 lg:grid-cols-3">
              <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                <h2 className="mb-3 text-lg font-semibold">Memory ({data.groups.memory.length})</h2>
                {data.groups.memory.length === 0 ? (
                  <p className="text-sm text-white/50">Keine Treffer.</p>
                ) : (
                  <ul className="space-y-2">
                    {data.groups.memory.map((item) => (
                      <li key={item.id} className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                        <Link href="/app/knowledge" className="font-medium hover:text-violet-200">
                          {item.title}
                        </Link>
                        <p className="mt-1 text-xs text-white/50">{item.task_type} · v{item.version}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                <h2 className="mb-3 text-lg font-semibold">Agenten ({data.groups.agents.length})</h2>
                {data.groups.agents.length === 0 ? (
                  <p className="text-sm text-white/50">Keine Treffer.</p>
                ) : (
                  <ul className="space-y-2">
                    {data.groups.agents.map((agent) => (
                      <li key={agent.id} className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                        <Link href="/app/agents" className="font-medium hover:text-violet-200">
                          {agent.name}
                        </Link>
                        <p className="mt-1 text-xs text-white/50">{agent.role}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                <h2 className="mb-3 text-lg font-semibold">Vorlagen ({data.groups.templates.length})</h2>
                {data.groups.templates.length === 0 ? (
                  <p className="text-sm text-white/50">Keine Treffer.</p>
                ) : (
                  <ul className="space-y-2">
                    {data.groups.templates.map((template) => (
                      <li key={template.id} className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                        <Link href="/app/templates" className="font-medium hover:text-violet-200">
                          {template.name}
                        </Link>
                        <p className="mt-1 text-xs text-white/50">{template.task_type}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        ) : null}
      </section>
    </main>
  );
}
