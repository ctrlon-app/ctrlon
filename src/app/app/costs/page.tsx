"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";

interface CostsResponse {
  totals: {
    calls: number;
    cost_eur: number;
    input_tokens: number;
    output_tokens: number;
    success_rate: number | null;
    avg_latency_ms: number | null;
  };
  by_model: Array<{
    model_slug: string;
    provider: string;
    calls: number;
    cost_eur: number;
    input_tokens: number;
    output_tokens: number;
    avg_latency_ms: number | null;
    errors: number;
  }>;
  by_day: Array<{ date: string; calls: number; cost_eur: number }>;
  by_mission: Array<{ mission_id: string; calls: number; cost_eur: number }>;
}

function formatCost(value: number): string {
  return new Intl.NumberFormat("de-DE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value);
}

export default function CostsPage() {
  const [data, setData] = useState<CostsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/costs", {
        headers: { Accept: "application/json" },
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Kostenübersicht konnte nicht geladen werden."
        );
      }
      setData(payload as CostsResponse);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Kostenübersicht konnte nicht geladen werden."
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
            Transparenz
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Deine{" "}
            <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
              Kosten
            </span>
          </h1>
          <p className="mt-2 text-sm text-white/60">
            Aufrufe, Tokens und Kosten je Modell, Tag und Mission. Es werden
            ausschließlich tatsächlich aufgezeichnete Aufrufe angezeigt.
          </p>
        </div>

        {error ? (
          <div role="alert" className="mb-6 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </div>
        ) : null}

        {loading ? (
          <p className="text-sm text-white/50">Kostenübersicht wird geladen …</p>
        ) : data ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">Gesamtkosten</p>
                <p className="mt-2 text-2xl font-semibold">{formatCost(data.totals.cost_eur)}</p>
                <p className="mt-1 text-xs text-white/50">{data.totals.calls} Aufrufe</p>
              </div>
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">Tokens</p>
                <p className="mt-2 text-2xl font-semibold">
                  {data.totals.input_tokens.toLocaleString("de-DE")} / {data.totals.output_tokens.toLocaleString("de-DE")}
                </p>
                <p className="mt-1 text-xs text-white/50">Eingabe / Ausgabe</p>
              </div>
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">Erfolgsquote</p>
                <p className="mt-2 text-2xl font-semibold">
                  {data.totals.success_rate === null
                    ? "—"
                    : `${Math.round(data.totals.success_rate * 100)} %`}
                </p>
                <p className="mt-1 text-xs text-white/50">aufgezeichnete Aufrufe</p>
              </div>
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">Ø Latenz</p>
                <p className="mt-2 text-2xl font-semibold">
                  {data.totals.avg_latency_ms === null ? "—" : `${data.totals.avg_latency_ms} ms`}
                </p>
                <p className="mt-1 text-xs text-white/50">
                  <Link href="/app/models" className="text-violet-300 underline hover:text-violet-200">
                    Zum Modellvergleich
                  </Link>
                </p>
              </div>
            </div>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-4 text-lg font-semibold">Nach Modell</h2>
              {data.by_model.length === 0 ? (
                <p className="text-sm text-white/50">Noch keine Modellaufrufe aufgezeichnet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="text-xs uppercase tracking-wider text-violet-300/70">
                      <tr>
                        <th className="pb-2">Modell</th>
                        <th className="pb-2">Aufrufe</th>
                        <th className="pb-2">Tokens (ein/aus)</th>
                        <th className="pb-2">Kosten</th>
                        <th className="pb-2">Fehler</th>
                        <th className="pb-2">Ø Latenz</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-violet-300/10">
                      {data.by_model.map((entry) => (
                        <tr key={`${entry.provider}-${entry.model_slug}`}>
                          <td className="py-2">
                            <p className="font-medium">{entry.model_slug}</p>
                            <p className="text-xs text-white/40">{entry.provider}</p>
                          </td>
                          <td className="py-2">{entry.calls}</td>
                          <td className="py-2 text-xs text-white/60">
                            {entry.input_tokens.toLocaleString("de-DE")} / {entry.output_tokens.toLocaleString("de-DE")}
                          </td>
                          <td className="py-2">{formatCost(entry.cost_eur)}</td>
                          <td className="py-2">{entry.errors}</td>
                          <td className="py-2">{entry.avg_latency_ms === null ? "—" : `${entry.avg_latency_ms} ms`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
              <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                <h2 className="mb-4 text-lg font-semibold">Nach Tag</h2>
                {data.by_day.length === 0 ? (
                  <p className="text-sm text-white/50">Noch keine Daten.</p>
                ) : (
                  <ul className="space-y-2">
                    {data.by_day.map((day) => (
                      <li key={day.date} className="flex items-center justify-between rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                        <span>{day.date}</span>
                        <span className="text-xs text-white/50">{day.calls} Aufrufe · {formatCost(day.cost_eur)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                <h2 className="mb-4 text-lg font-semibold">Top-Missionen</h2>
                {data.by_mission.length === 0 ? (
                  <p className="text-sm text-white/50">Noch keine Daten.</p>
                ) : (
                  <ul className="space-y-2">
                    {data.by_mission.map((entry) => (
                      <li key={entry.mission_id} className="flex items-center justify-between gap-2 rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                        <span className="truncate font-mono text-xs text-white/60">{entry.mission_id}</span>
                        <span className="shrink-0 text-xs text-white/50">{entry.calls} Aufrufe · {formatCost(entry.cost_eur)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <Link href="/app/missions" className="mt-4 inline-block text-xs text-violet-300 underline hover:text-violet-200">
                  Zu den Missionen
                </Link>
              </section>
            </div>
          </div>
        ) : null}
      </section>
    </main>
  );
}
