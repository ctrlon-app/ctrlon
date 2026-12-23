"use client";

import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";

interface StatusResponse {
  ok: boolean;
  status: string;
  timestamp: string;
  app_version: string;
  cost: { mode: string; paid_fallback_allowed: boolean };
  database: {
    connected: boolean;
    migrations: Record<string, boolean | null>;
    missing_migrations: string[];
  };
  providers: {
    total: number;
    connected: number;
    items: Array<{
      key: string;
      display_name: string;
      connected: boolean;
      billing_mode: string;
      privacy_tier: string;
      model_count: number;
    }>;
  };
}

const MIGRATION_LABELS: Record<string, string> = {
  waitlist: "Waitlist",
  contact_messages: "Kontaktnachrichten",
  missions: "Missionen",
  profiles: "Profile",
  agents: "Agenten",
  knowledge_items: "Wissen",
  usage_costs: "Nutzungskosten",
  mission_runs: "Missionsläufe",
  run_logs: "Ausführungsprotokolle",
  capabilities: "Fähigkeiten",
  rate_limit_buckets: "Verteiltes Rate-Limiting",
  mission_leases: "Missions-Leases",
  execution_jobs: "Ausführungsjobs",
  mission_templates: "Vorlagen",
  notifications: "Benachrichtigungen",
};

export default function StatusPage() {
  const [data, setData] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/status", {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Systemstatus konnte nicht geladen werden."
        );
      }
      setData(payload as StatusResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Systemstatus konnte nicht geladen werden.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      await load();
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [load]);

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#0B0820] px-6 pb-16 text-white">
      <div className="pointer-events-none absolute left-1/2 top-[-160px] h-[700px] w-[1000px] -translate-x-1/2 rounded-full bg-violet-600/50 blur-[140px]" />
      <div className="pointer-events-none absolute right-[-180px] top-1/3 h-[600px] w-[600px] rounded-full bg-fuchsia-600/25 blur-[140px]" />
      <div className="pointer-events-none absolute left-[-180px] top-2/3 h-[600px] w-[600px] rounded-full bg-indigo-600/30 blur-[140px]" />

      <AppHeader />

      <section className="relative z-10 mx-auto w-full max-w-4xl">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
              Betrieb
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              System{" "}
              <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
                status
              </span>
            </h1>
            <p className="mt-2 text-sm text-white/60">
              Datenbank, Migrationen, Kostenmodus und Provider-Erreichbarkeit.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              load().finally(() => setLoading(false));
            }}
            disabled={loading}
            className="rounded-xl border border-violet-300/20 bg-white/5 px-4 py-2 text-sm text-violet-200 transition hover:bg-white/10 disabled:opacity-40"
          >
            {loading ? "Aktualisiert…" : "Aktualisieren"}
          </button>
        </div>

        {error ? (
          <div role="alert" className="mb-6 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </div>
        ) : null}

        {loading && !data ? (
          <p className="text-sm text-white/50">Systemstatus wird geladen …</p>
        ) : data ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">Gesamtstatus</p>
                <p className={`mt-2 text-2xl font-semibold ${data.ok ? "text-emerald-300" : "text-amber-300"}`}>
                  {data.ok ? "Betriebsbereit" : "Eingeschränkt"}
                </p>
                <p className="mt-1 text-xs text-white/50">Version {data.app_version}</p>
              </div>
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">Datenbank</p>
                <p className={`mt-2 text-2xl font-semibold ${data.database.connected ? "text-emerald-300" : "text-rose-300"}`}>
                  {data.database.connected ? "Verbunden" : "Nicht erreichbar"}
                </p>
                <p className="mt-1 text-xs text-white/50">
                  {data.database.missing_migrations.length} fehlende Migrationen
                </p>
              </div>
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">Kostenmodus</p>
                <p className="mt-2 text-2xl font-semibold">{data.cost.mode}</p>
                <p className="mt-1 text-xs text-white/50">
                  Paid-Fallback: {data.cost.paid_fallback_allowed ? "erlaubt" : "gesperrt"}
                </p>
              </div>
            </div>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-4 text-lg font-semibold">Migrationen</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {Object.entries(data.database.migrations).map(([key, present]) => (
                  <li key={key} className="flex items-center justify-between gap-2 rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                    <span>{MIGRATION_LABELS[key] ?? key}</span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                        present
                          ? "border-emerald-300/30 bg-emerald-500/10 text-emerald-200"
                          : "border-rose-300/30 bg-rose-500/10 text-rose-200"
                      }`}
                    >
                      {present ? "Vorhanden" : "Fehlt"}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-xs text-white/40">
                Stand: {new Date(data.timestamp).toLocaleString("de-DE")}
              </p>
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-4 text-lg font-semibold">
                Provider ({data.providers.connected}/{data.providers.total} verbunden)
              </h2>
              <ul className="space-y-2">
                {data.providers.items.map((provider) => (
                  <li key={provider.key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                    <span className="font-medium">{provider.display_name}</span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-white/50">
                      <span>{provider.model_count} Modelle · {provider.billing_mode} · {provider.privacy_tier}</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 font-semibold ${
                          provider.connected
                            ? "border-emerald-300/30 bg-emerald-500/10 text-emerald-200"
                            : "border-white/20 bg-white/5 text-white/50"
                        }`}
                      >
                        {provider.connected ? "Verbunden" : "Nicht verbunden"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : null}
      </section>
    </main>
  );
}
