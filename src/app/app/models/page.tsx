"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";

interface ModelComparisonRow {
  slug: string;
  model_id: string;
  display_name: string;
  provider: string;
  is_available: boolean;
  billing_mode: string;
  privacy_tier: string;
  cost_input_per_1m_eur: number;
  cost_output_per_1m_eur: number;
  context_length: number | null;
  quality_score: number;
  strengths: string[];
  usage_calls: number;
  usage_cost_eur: number;
  avg_latency_ms: number | null;
  errors: number;
}

interface AgentComparisonRow {
  key: string;
  name: string;
  role: string;
  description: string;
  capabilities: string[];
  preferred_model_slug: string | null;
  is_builtin: boolean;
  is_active: boolean;
}

interface ModelsResponse {
  cost: { mode: string; effective_mode: string; paid_fallback_allowed: boolean };
  connected_provider_count: number;
  has_connected_model: boolean;
  models: ModelComparisonRow[];
  agents: AgentComparisonRow[];
}

function formatCost(value: number): string {
  return new Intl.NumberFormat("de-DE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value);
}

export default function ModelsPage() {
  const [data, setData] = useState<ModelsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/models", {
        headers: { Accept: "application/json" },
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Modellvergleich konnte nicht geladen werden."
        );
      }
      setData(payload as ModelsResponse);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Modellvergleich konnte nicht geladen werden."
      );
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

      <section className="relative z-10 mx-auto w-full max-w-6xl">
        <div className="mb-8">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
            Vergleich
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Modelle &{" "}
            <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
              Agenten
            </span>
          </h1>
          <p className="mt-2 text-sm text-white/60">
            Verfügbarkeit, Kosten, Datenschutzstufe und bisherige Nutzung im
            direkten Vergleich.
          </p>
        </div>

        {error ? (
          <div role="alert" className="mb-6 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </div>
        ) : null}

        {loading ? (
          <p className="text-sm text-white/50">Modellvergleich wird geladen …</p>
        ) : data ? (
          <div className="space-y-6">
            <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5 text-sm text-white/70">
              Kostenmodus: <span className="font-semibold text-white">{data.cost.mode}</span> ·
              Paid-Fallback: <span className="font-semibold text-white">{data.cost.paid_fallback_allowed ? "erlaubt" : "gesperrt"}</span> ·
              verbundene Provider: <span className="font-semibold text-white">{data.connected_provider_count}</span> ·
              {data.has_connected_model ? " mindestens ein Modell verfügbar" : " kein ausführbares Modell verbunden"}
              <Link href="/app/costs" className="ml-2 text-violet-300 underline hover:text-violet-200">
                Zur Kostenübersicht
              </Link>
            </div>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-4 text-lg font-semibold">Modelle</h2>
              {data.models.length === 0 ? (
                <p className="text-sm text-white/50">Keine Modelle im Katalog vorhanden.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <thead className="text-xs uppercase tracking-wider text-violet-300/70">
                      <tr>
                        <th className="pb-2">Modell</th>
                        <th className="pb-2">Status</th>
                        <th className="pb-2">Abrechnung</th>
                        <th className="pb-2">Datenschutz</th>
                        <th className="pb-2">Kosten / 1M (ein/aus)</th>
                        <th className="pb-2">Kontext</th>
                        <th className="pb-2">Qualität</th>
                        <th className="pb-2">Nutzung</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-violet-300/10">
                      {data.models.map((model) => (
                        <tr key={model.slug}>
                          <td className="py-2">
                            <p className="font-medium">{model.display_name}</p>
                            <p className="text-xs text-white/40">{model.slug}</p>
                          </td>
                          <td className="py-2">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                model.is_available
                                  ? "border-emerald-300/30 bg-emerald-500/10 text-emerald-200"
                                  : "border-white/20 bg-white/5 text-white/50"
                              }`}
                            >
                              {model.is_available ? "Verfügbar" : "Nicht verbunden"}
                            </span>
                          </td>
                          <td className="py-2 text-xs">{model.billing_mode}</td>
                          <td className="py-2 text-xs">{model.privacy_tier}</td>
                          <td className="py-2 text-xs">
                            {formatCost(model.cost_input_per_1m_eur)} / {formatCost(model.cost_output_per_1m_eur)}
                          </td>
                          <td className="py-2 text-xs">
                            {model.context_length ? model.context_length.toLocaleString("de-DE") : "—"}
                          </td>
                          <td className="py-2 text-xs">{model.quality_score.toFixed(2)}</td>
                          <td className="py-2 text-xs">
                            {model.usage_calls} Aufrufe · {formatCost(model.usage_cost_eur)}
                            {model.avg_latency_ms ? ` · ${model.avg_latency_ms} ms` : ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-4 text-lg font-semibold">Agenten</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {data.agents.map((agent) => (
                  <div key={`${agent.is_builtin ? "builtin" : "custom"}-${agent.key}`} className="rounded-xl border border-violet-300/10 bg-white/5 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">{agent.name}</p>
                      <span className="rounded-full border border-violet-300/20 bg-white/5 px-2 py-0.5 text-[11px] text-white/60">
                        {agent.is_builtin ? "Eingebaut" : "Benutzerdefiniert"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-white/40">{agent.key} · {agent.role}</p>
                    <p className="mt-2 text-sm text-white/70">{agent.description || "Keine Beschreibung."}</p>
                    <p className="mt-2 text-xs text-white/50">
                      Fähigkeiten: {agent.capabilities.length > 0 ? agent.capabilities.join(", ") : "—"}
                    </p>
                    <p className="mt-1 text-xs text-white/50">
                      Bevorzugtes Modell: {agent.preferred_model_slug ?? "automatisch"}
                    </p>
                  </div>
                ))}
              </div>
              <Link href="/app/agents" className="mt-4 inline-block text-xs text-violet-300 underline hover:text-violet-200">
                Agenten verwalten
              </Link>
            </section>
          </div>
        ) : null}
      </section>
    </main>
  );
}
