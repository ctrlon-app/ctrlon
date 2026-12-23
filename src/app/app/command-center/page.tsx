"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";

interface DashboardResponse {
  stats: {
    missions_total: number;
    missions_by_status: Record<string, number>;
    pending_approvals: number;
    total_cost_eur: number;
    knowledge_count: number;
    memory_count: number;
    custom_agent_count: number;
    active_policy_count: number;
  };
  recent_missions: Array<{
    id: string;
    goal: string;
    status: string;
    cost_mode: string;
    created_at: string;
  }>;
  recent_logs: Array<{
    id: string;
    mission_id: string | null;
    level: string;
    event_type: string;
    message: string;
    created_at: string;
  }>;
  usage_by_model: Array<{ model_slug: string; runs: number; cost_eur: number }>;
  providers: {
    cost_mode: string;
    allow_paid_fallback: boolean;
    connected_provider_count: number;
    has_connected_model: boolean;
    privacy_requirement_active: boolean;
    providers: Array<{
      key: string;
      display_name: string;
      is_connected: boolean;
      billing_mode: string;
      privacy_tier: string;
      model_count: number;
    }>;
  };
  migration_warnings: string[];
}

interface LearningSummary {
  summary: {
    real_outcome_count: number;
    real_mission_count: number;
    success_rate: number | null;
    sufficient_for_recommendation: boolean;
    message: string | null;
    strategy_count: number;
    active_candidate_count: number;
    recommended_candidate_count: number;
    active_insight_count: number;
  };
  synthetic: {
    experiment_count: number;
    included_in_product_metrics: false;
    note: string;
  };
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Entwurf",
  planning: "Planung",
  awaiting_confirmation: "Bestätigung ausstehend",
  running: "Läuft",
  awaiting_approval: "Freigabe ausstehend",
  paused: "Pausiert",
  completed: "Abgeschlossen",
  failed: "Fehlgeschlagen",
  cancelled: "Abgebrochen",
};

const COST_MODE_LABELS: Record<string, string> = {
  free_only: "Nur kostenlos",
  byok_only: "Nur eigene Schlüssel (BYOK)",
  user_approved_paid: "Kostenpflichtig nur mit Freigabe",
};

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("de-DE", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatCost(value: number): string {
  return `${value.toFixed(4).replace(".", ",")} €`;
}

export default function CommandCenterPage() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [learning, setLearning] = useState<LearningSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/dashboard", {
        headers: { Accept: "application/json" },
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Kommandozentrale konnte nicht geladen werden."
        );
      }
      setData(payload as DashboardResponse);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Kommandozentrale konnte nicht geladen werden."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    async function init() {
      await load();
    }
    init();
  }, [load]);

  useEffect(() => {
    let active = true;
    fetch("/api/learning", { headers: { Accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!active || !payload) return;
        setLearning({
          summary: payload.summary,
          synthetic: payload.synthetic,
        });
      })
      .catch(() => {
        // Learning-Zusammenfassung ist optional; Fehler nicht sichtbar machen.
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#0B0820] px-6 pb-16 text-white">
      <div className="pointer-events-none absolute left-1/2 top-[-160px] h-[700px] w-[1000px] -translate-x-1/2 rounded-full bg-violet-600/50 blur-[140px]" />
      <div className="pointer-events-none absolute right-[-180px] top-1/3 h-[600px] w-[600px] rounded-full bg-fuchsia-600/25 blur-[140px]" />
      <div className="pointer-events-none absolute left-[-180px] top-2/3 h-[600px] w-[600px] rounded-full bg-indigo-600/30 blur-[140px]" />

      <AppHeader />

      <section className="relative z-10 mx-auto w-full max-w-6xl">
        <div className="mb-8">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
            Kommandozentrale
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Deine{" "}
            <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
              Übersicht
            </span>
          </h1>
          <p className="mt-2 text-sm text-white/60">
            Missionen, Freigaben, Kosten und Provider-Status auf einen Blick.
          </p>
        </div>

        {error ? (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300"
          >
            {error}
          </div>
        ) : null}

        {loading && !data ? (
          <p className="text-sm text-white/50">Übersicht wird geladen …</p>
        ) : data ? (
          <div className="space-y-6">
            {data.migration_warnings.length > 0 ? (
              <div className="rounded-xl border border-amber-300/30 bg-amber-500/10 p-4 text-sm text-amber-200">
                <p className="font-semibold">Datenbank-Migration ausstehend</p>
                <p className="mt-1 text-amber-200/80">
                  Folgende Tabellen sind noch nicht verfügbar:{" "}
                  {data.migration_warnings.join(", ")}. Wende die vorbereitete
                  Migration an, um alle Funktionen zu nutzen.
                </p>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">
                  Missionen
                </p>
                <p className="mt-2 text-3xl font-semibold">
                  {data.stats.missions_total}
                </p>
                <p className="mt-1 text-xs text-white/50">
                  {data.stats.missions_by_status.completed ?? 0} abgeschlossen ·{" "}
                  {data.stats.missions_by_status.running ?? 0} laufend
                </p>
              </div>
              <div className="rounded-2xl border border-amber-300/25 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-amber-300/70">
                  Offene Freigaben
                </p>
                <p className="mt-2 text-3xl font-semibold">
                  {data.stats.pending_approvals}
                </p>
                <Link
                  href="/app/missions"
                  className="mt-1 inline-block text-xs text-violet-300 underline hover:text-violet-200"
                >
                  Zu den Missionen
                </Link>
              </div>
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">
                  Modellkosten gesamt
                </p>
                <p className="mt-2 text-3xl font-semibold">
                  {formatCost(data.stats.total_cost_eur)}
                </p>
                <p className="mt-1 text-xs text-white/50">
                  Modus:{" "}
                  {COST_MODE_LABELS[data.providers.cost_mode] ??
                    data.providers.cost_mode}
                </p>
              </div>
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">
                  Wissen & Memory
                </p>
                <p className="mt-2 text-3xl font-semibold">
                  {data.stats.knowledge_count + data.stats.memory_count}
                </p>
                <p className="mt-1 text-xs text-white/50">
                  {data.stats.knowledge_count} Wissensquellen ·{" "}
                  {data.stats.memory_count} Memory-Einträge
                </p>
              </div>
            </div>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold">Organisationen</h2>
                  <p className="mt-1 text-xs text-white/50">
                    Teams verwalten, Mitglieder einladen und Rollen zuweisen.
                  </p>
                </div>
                <Link
                  href="/app/organizations"
                  className="rounded-lg border border-violet-300/25 bg-violet-500/15 px-3 py-1.5 text-xs font-medium text-violet-100 transition hover:bg-violet-500/25"
                >
                  Organisationen öffnen
                </Link>
              </div>
              {data.stats.custom_agent_count !== undefined ? null : (
                <p className="mt-4 text-sm text-white/50">
                  Organisationen werden geladen …
                </p>
              )}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold">Learning Engine</h2>
                  <p className="mt-1 text-xs text-white/50">
                    Reale Missions-Outcomes, Evidenz und kontrollierte
                    Strategieänderungen. Synthetische Benchmarks werden getrennt
                    ausgewiesen und nie in produktive Kennzahlen verrechnet.
                  </p>
                </div>
                <Link
                  href="/app/learning"
                  className="rounded-lg border border-violet-300/25 bg-violet-500/15 px-3 py-1.5 text-xs font-medium text-violet-100 transition hover:bg-violet-500/25"
                >
                  Learning-Dashboard öffnen
                </Link>
              </div>
              {learning ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                    <p className="text-xs text-white/50">Reale Outcomes</p>
                    <p className="mt-1 text-2xl font-semibold">
                      {learning.summary.real_outcome_count}
                    </p>
                    <p className="text-xs text-white/40">
                      {learning.summary.real_mission_count} Missionen
                    </p>
                  </div>
                  <div className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                    <p className="text-xs text-white/50">Erfolgsquote (real)</p>
                    <p className="mt-1 text-2xl font-semibold">
                      {learning.summary.success_rate === null
                        ? "—"
                        : `${(learning.summary.success_rate * 100).toFixed(1).replace(".", ",")} %`}
                    </p>
                  </div>
                  <div className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                    <p className="text-xs text-white/50">Aktive Strategie</p>
                    <p className="mt-1 text-2xl font-semibold">
                      {learning.summary.active_candidate_count}
                    </p>
                    <p className="text-xs text-white/40">
                      {learning.summary.recommended_candidate_count} empfohlen
                    </p>
                  </div>
                  <div className="rounded-xl border border-sky-300/15 bg-sky-500/5 p-3 text-sm">
                    <p className="text-xs text-sky-200/70">
                      Synthetische Experimente (getrennt)
                    </p>
                    <p className="mt-1 text-2xl font-semibold text-sky-100">
                      {learning.synthetic.experiment_count}
                    </p>
                    <p className="text-xs text-sky-100/50">
                      nicht in produktiven Kennzahlen
                    </p>
                  </div>
                </div>
              ) : (
                <p className="mt-4 text-sm text-white/50">
                  Learning-Zusammenfassung wird geladen oder ist noch nicht
                  verfügbar.
                </p>
              )}
              {learning?.summary.message ? (
                <p className="mt-3 text-xs text-amber-200">
                  {learning.summary.message}
                </p>
              ) : null}
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
              <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                <h2 className="mb-4 text-lg font-semibold">Provider & Modus</h2>
                <p className="text-sm text-white/60">
                  Verbundene Provider: {data.providers.connected_provider_count}{" "}
                  · Kostenmodus:{" "}
                  {COST_MODE_LABELS[data.providers.cost_mode] ??
                    data.providers.cost_mode}
                  {data.providers.allow_paid_fallback
                    ? " · Paid-Fallback aktiv"
                    : " · kein Paid-Fallback"}
                </p>
                {data.providers.privacy_requirement_active ? (
                  <p className="mt-2 text-xs text-amber-200">
                    Datenschutz-Regel aktiv: Externe Modelle benötigen eine
                    ausdrückliche Freigabe.
                  </p>
                ) : null}
                <ul className="mt-4 space-y-2">
                  {data.providers.providers.map((provider) => (
                    <li
                      key={provider.key}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm"
                    >
                      <span className="font-medium">{provider.display_name}</span>
                      <span className="flex items-center gap-2 text-xs text-white/50">
                        <span>
                          {provider.model_count} Modelle · {provider.billing_mode}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 font-semibold ${
                            provider.is_connected
                              ? "border-emerald-300/30 bg-emerald-500/10 text-emerald-200"
                              : "border-white/20 bg-white/5 text-white/50"
                          }`}
                        >
                          {provider.is_connected ? "Verbunden" : "Nicht verbunden"}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <Link
                  href="/app/settings"
                  className="mt-4 inline-block text-xs text-violet-300 underline hover:text-violet-200"
                >
                  Provider-Status & Einstellungen
                </Link>
              </section>

              <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                <h2 className="mb-4 text-lg font-semibold">
                  Letzte Missionen
                </h2>
                {data.recent_missions.length === 0 ? (
                  <p className="text-sm text-white/50">
                    Noch keine Missionen vorhanden.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {data.recent_missions.map((mission) => (
                      <li
                        key={mission.id}
                        className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm"
                      >
                        <p className="line-clamp-1 font-medium">
                          {mission.goal}
                        </p>
                        <p className="mt-1 text-xs text-white/50">
                          {STATUS_LABELS[mission.status] ?? mission.status} ·{" "}
                          {formatDateTime(mission.created_at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
                <Link
                  href="/app/missions"
                  className="mt-4 inline-block text-xs text-violet-300 underline hover:text-violet-200"
                >
                  Alle Missionen öffnen
                </Link>
              </section>

              <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                <h2 className="mb-4 text-lg font-semibold">
                  Nutzung nach Modell
                </h2>
                {data.usage_by_model.length === 0 ? (
                  <p className="text-sm text-white/50">
                    Noch keine Modellaufrufe aufgezeichnet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {data.usage_by_model.map((entry) => (
                      <li
                        key={entry.model_slug}
                        className="flex items-center justify-between gap-2 rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm"
                      >
                        <span className="truncate">{entry.model_slug}</span>
                        <span className="text-xs text-white/50">
                          {entry.runs} Aufrufe · {formatCost(entry.cost_eur)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                <h2 className="mb-4 text-lg font-semibold">
                  Letzte Protokolleinträge
                </h2>
                {data.recent_logs.length === 0 ? (
                  <p className="text-sm text-white/50">
                    Noch keine Ausführungsprotokolle vorhanden.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {data.recent_logs.map((log) => (
                      <li
                        key={log.id}
                        className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm"
                      >
                        <p className="text-white/80">{log.message}</p>
                        <p className="mt-1 text-xs text-white/40">
                          {log.level} · {formatDateTime(log.created_at)}
                        </p>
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
