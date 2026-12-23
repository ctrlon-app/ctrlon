"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";

interface LearningDashboardResponse {
  generated_at: string;
  summary: {
    real_outcome_count: number;
    real_mission_count: number;
    success_count: number;
    failure_count: number;
    success_rate: number | null;
    success_rate_wilson_low: number | null;
    success_rate_wilson_high: number | null;
    min_sample_requirement: number;
    sufficient_for_recommendation: boolean;
    message: string | null;
    strategy_count: number;
    active_candidate_count: number;
    recommended_candidate_count: number;
    active_insight_count: number;
    contradiction_count: number;
    data_origin: "real";
  };
  synthetic: {
    experiment_count: number;
    latest_experiment_at: string | null;
    included_in_product_metrics: false;
    note: string;
  };
  strategies: Array<{
    strategy_key: string;
    structure_key: string;
    label: string;
    variant: string;
    task_class: string;
    complexity: string;
    intent: string;
    n: number;
    successes: number;
    failures: number;
    success_rate: number | null;
    success_rate_wilson_low: number | null;
    success_rate_wilson_high: number | null;
    avg_quality: number | null;
    avg_cost_eur: number | null;
    avg_latency_ms: number | null;
    avg_duration_ms: number | null;
    data_quality: { score: number; level: string; missing_fields: string[] };
    sufficient: boolean;
    sample_requirement: number;
    message: string | null;
  }>;
  comparisons: Array<{
    comparison_group: { task_class: string; complexity: string; intent: string };
    baseline: {
      strategy_key: string;
      label: string;
      variant: string;
      n: number;
      success_rate: number | null;
      avg_quality: number | null;
      avg_cost_eur: number | null;
    };
    candidate: {
      strategy_key: string;
      label: string;
      variant: string;
      n: number;
      success_rate: number | null;
      avg_quality: number | null;
      avg_cost_eur: number | null;
    };
    sufficient: boolean;
    verdict: string;
    message: string;
    reasons: string[];
    deltas: {
      success_rate: number | null;
      avg_quality: number | null;
      avg_cost_eur: number | null;
      avg_latency_ms: number | null;
      avg_duration_ms: number | null;
    };
    criteria: {
      min_candidate_samples: number;
      min_baseline_samples: number;
      min_success_rate_improvement: number;
      min_ci_margin: number;
      confidence_level: number;
    };
  }>;
  candidates: Array<{
    id: string;
    task_class: string;
    complexity: string;
    intent: string;
    variant: string;
    candidate_strategy_key: string;
    baseline_strategy_key: string | null;
    label: string;
    status: string;
    evidence_level: string;
    improvement_json: Record<string, unknown>;
    approved_by: string | null;
    approved_at: string | null;
    activated_at: string | null;
    rolled_back_at: string | null;
    rollback_reason: string | null;
    created_at: string;
    monitoring: {
      status: string;
      n: number;
      successes: number;
      success_rate: number | null;
      baseline_success_rate: number | null;
      threshold: number | null;
      message: string;
    } | null;
  }>;
  insights: Array<{
    id: string;
    kind: string;
    status: string;
    title: string;
    statement: string;
    origin: string;
    evidence_level: string;
    data_origin: string;
    trust_level: string;
    confidence: number | null;
    version: number;
    task_class: string | null;
    complexity: string | null;
    intent: string | null;
    subject_key: string;
    trend: string;
    contradiction_flag: boolean;
    expired: boolean;
    valid_from: string;
    expires_at: string | null;
    recheck_at: string | null;
    created_at: string;
  }>;
  experiments: Array<{
    id: string;
    name: string;
    kind: string;
    status: string;
    task_class: string;
    complexity: string;
    intent: string;
    origin: string;
    evidence_level: string;
    baseline_variant: string;
    candidate_variant: string;
    case_count: number;
    baseline_score: number | null;
    candidate_score: number | null;
    comparison: Record<string, unknown>;
    created_at: string;
  }>;
  outcomes_recent: Array<{
    id: string;
    mission_id: string;
    revision: number;
    task_class: string;
    complexity: string;
    intent: string;
    strategy_key: string;
    strategy_variant: string;
    outcome_status: string;
    success: boolean;
    quality_score: number | null;
    cost_eur: number | null;
    duration_ms: number;
    retries: number;
    rework_count: number;
    user_correction_count: number;
    learning_candidate_id: string | null;
    dimensions: Record<
      string,
      { raw: number | null; score: number | null; measured: boolean; source: string }
    >;
    created_at: string;
  }>;
  migration_warnings: string[];
}

const VARIANT_LABELS: Record<string, string> = {
  fast: "Schnell",
  balanced: "Ausgewogen",
  thorough: "Gründlich",
  parallel: "Parallel",
  custom: "Manuell",
};

const CANDIDATE_STATUS_LABELS: Record<string, string> = {
  candidate: "Kandidat",
  recommended: "Empfohlen",
  approved_active: "Freigegeben & aktiv",
  rejected: "Abgelehnt",
  rolled_back: "Zurückgerollt",
  superseded: "Abgelöst",
};

const INSIGHT_KIND_LABELS: Record<string, string> = {
  observed_fact: "Beobachteter Fakt",
  statistical_finding: "Statistischer Befund",
  hypothesis: "Hypothese",
  user_preference: "Nutzerpräferenz",
  validated_recommendation: "Validierte Empfehlung",
};

const INSIGHT_STATUS_LABELS: Record<string, string> = {
  active: "Aktiv",
  superseded: "Abgelöst",
  retracted: "Zurückgezogen",
  rolled_back: "Zurückgerollt",
};

const VERDICT_LABELS: Record<string, string> = {
  candidate_better: "Kandidat messbar besser",
  baseline_better: "Baseline messbar besser",
  inconclusive: "Kein belastbarer Unterschied",
  insufficient_data: "Datenbasis nicht ausreichend",
};

const INTENTS = ["research", "analysis", "text", "automation", "general"] as const;
const COMPLEXITIES = ["low", "medium", "high"] as const;
const VARIANTS = ["fast", "balanced", "thorough", "parallel"] as const;

function formatPercent(value: number | null): string {
  if (value === null) return "—";
  return `${(value * 100).toFixed(1).replace(".", ",")} %`;
}

function formatNumber(value: number | null, digits = 2): string {
  if (value === null) return "—";
  return value.toFixed(digits).replace(".", ",");
}

function formatCost(value: number | null): string {
  if (value === null) return "—";
  return `${value.toFixed(4).replace(".", ",")} €`;
}

function formatDateTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("de-DE", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function LearningPage() {
  const [data, setData] = useState<LearningDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [rollbackReasons, setRollbackReasons] = useState<Record<string, string>>({});

  const [expTaskClass, setExpTaskClass] = useState("research");
  const [expComplexity, setExpComplexity] = useState("low");
  const [expIntent, setExpIntent] = useState("research");
  const [expCandidate, setExpCandidate] = useState("thorough");
  const [expBaseline, setExpBaseline] = useState("balanced");
  const [expRunning, setExpRunning] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/learning", {
        headers: { Accept: "application/json" },
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Learning-Engine konnte nicht geladen werden."
        );
      }
      setData(payload as LearningDashboardResponse);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Learning-Engine konnte nicht geladen werden."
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

  async function runExperiment() {
    setExpRunning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/learning/experiments", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          task_class: expTaskClass.trim(),
          complexity: expComplexity,
          intent: expIntent,
          candidate_variant: expCandidate,
          baseline_variant: expBaseline,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Experiment konnte nicht ausgeführt werden."
        );
      }
      const improvement =
        typeof payload?.result?.comparison?.improvement === "number"
          ? payload.result.comparison.improvement
          : null;
      setNotice(
        `Synthetischer Offline-Benchmark abgeschlossen (${payload?.result?.case_count ?? 0} Testfälle, simuliert, keine externen Aktionen). Kandidat: ${CANDIDATE_STATUS_LABELS[payload?.candidate?.status ?? ""] ?? payload?.candidate?.status ?? "—"}${improvement !== null ? `, Score-Differenz ${improvement >= 0 ? "+" : ""}${improvement.toFixed(3)}` : ""}.`
      );
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Experiment konnte nicht ausgeführt werden."
      );
    } finally {
      setExpRunning(false);
    }
  }

  async function approveCandidate(candidateId: string) {
    setActionBusy(candidateId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/learning/candidates/${candidateId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Freigabe fehlgeschlagen."
        );
      }
      setConfirmingId(null);
      setNotice(
        "Strategie wurde durch deine ausdrückliche Bestätigung aktiviert. Sicherheits-, Kosten- und Freigaberegeln bleiben unverändert. Rollback ist jederzeit möglich."
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Freigabe fehlgeschlagen.");
    } finally {
      setActionBusy(null);
    }
  }

  async function rollbackCandidate(candidateId: string) {
    setActionBusy(candidateId);
    setError(null);
    setNotice(null);
    try {
      const reason = rollbackReasons[candidateId]?.trim();
      const res = await fetch(`/api/learning/candidates/${candidateId}/rollback`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(reason ? { reason } : {}),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string" ? payload.error : "Rollback fehlgeschlagen."
        );
      }
      setNotice(
        typeof payload?.message === "string"
          ? payload.message
          : "Strategie wurde zurückgerollt."
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rollback fehlgeschlagen.");
    } finally {
      setActionBusy(null);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#0B0820] px-6 pb-16 text-white">
      <div className="pointer-events-none absolute left-1/2 top-[-160px] h-[700px] w-[1000px] -translate-x-1/2 rounded-full bg-violet-600/50 blur-[140px]" />
      <div className="pointer-events-none absolute right-[-180px] top-1/3 h-[600px] w-[600px] rounded-full bg-fuchsia-600/25 blur-[140px]" />
      <div className="pointer-events-none absolute left-[-180px] top-2/3 h-[600px] w-[600px] rounded-full bg-indigo-600/30 blur-[140px]" />

      <AppHeader />

      <section className="relative z-10 mx-auto w-full max-w-6xl">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
              Learning Engine
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Lernkreislauf{" "}
              <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
                nachvollziehbar
              </span>
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-white/60">
              Reale Missions-Outcomes, transparente Kriterien und kontrollierte
              Strategieänderungen. Empfehlungen entstehen nur bei ausreichender
              Datenbasis; synthetische Benchmarks werden getrennt ausgewiesen.
            </p>
          </div>
          <Link
            href="/app/command-center"
            className="text-xs text-violet-300 underline hover:text-violet-200"
          >
            Zur Kommandozentrale
          </Link>
        </div>

        {error ? (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300"
          >
            {error}
          </div>
        ) : null}
        {notice ? (
          <div
            role="status"
            className="mb-6 rounded-xl border border-emerald-300/30 bg-emerald-500/10 p-4 text-sm text-emerald-200"
          >
            {notice}
          </div>
        ) : null}

        {loading && !data ? (
          <p className="text-sm text-white/50">Learning-Dashboard wird geladen …</p>
        ) : data ? (
          <div className="space-y-6">
            {data.migration_warnings.length > 0 ? (
              <div className="rounded-xl border border-amber-300/30 bg-amber-500/10 p-4 text-sm text-amber-200">
                <p className="font-semibold">Hinweise zur Datenlage</p>
                <p className="mt-1 text-amber-200/80">
                  {data.migration_warnings.join(" · ")}
                </p>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">
                  Reale Missionen ausgewertet
                </p>
                <p className="mt-2 text-3xl font-semibold">
                  {data.summary.real_mission_count}
                </p>
                <p className="mt-1 text-xs text-white/50">
                  {data.summary.real_outcome_count} Ledger-Einträge (neueste
                  Revision je Mission)
                </p>
              </div>
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">
                  Erfolgsquote (real)
                </p>
                <p className="mt-2 text-3xl font-semibold">
                  {formatPercent(data.summary.success_rate)}
                </p>
                <p className="mt-1 text-xs text-white/50">
                  {data.summary.success_count} Erfolge · {data.summary.failure_count}{" "}
                  Fehlschläge
                  {data.summary.success_rate_wilson_low !== null &&
                  data.summary.success_rate_wilson_high !== null
                    ? ` · 95-%-KI [${formatPercent(data.summary.success_rate_wilson_low)}; ${formatPercent(data.summary.success_rate_wilson_high)}]`
                    : ""}
                </p>
              </div>
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">
                  Strategien / aktive Strategie
                </p>
                <p className="mt-2 text-3xl font-semibold">
                  {data.summary.strategy_count}
                </p>
                <p className="mt-1 text-xs text-white/50">
                  {data.summary.active_candidate_count} aktiv ·{" "}
                  {data.summary.recommended_candidate_count} empfohlen
                </p>
              </div>
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
                <p className="text-xs uppercase tracking-wider text-violet-300/70">
                  Erkenntnisse (Learning Memory)
                </p>
                <p className="mt-2 text-3xl font-semibold">
                  {data.summary.active_insight_count}
                </p>
                <p className="mt-1 text-xs text-white/50">
                  {data.summary.contradiction_count} markierte Widersprüche ·
                  Mindeststichprobe {data.summary.min_sample_requirement}
                </p>
              </div>
            </div>

            {data.summary.message ? (
              <div className="rounded-xl border border-amber-300/25 bg-amber-500/10 p-4 text-sm text-amber-100">
                {data.summary.message}
              </div>
            ) : null}

            <div className="rounded-2xl border border-sky-300/20 bg-sky-500/5 p-5 text-sm">
              <p className="font-semibold text-sky-200">
                Synthetische Benchmarks – getrennt von produktiven Kennzahlen
              </p>
              <p className="mt-1 text-sky-100/80">
                {data.synthetic.experiment_count} Experiment(e), zuletzt{" "}
                {formatDateTime(data.synthetic.latest_experiment_at)}. In
                produktiven Kennzahlen enthalten:{" "}
                {data.synthetic.included_in_product_metrics ? "ja" : "nein"}.{" "}
                {data.synthetic.note}
              </p>
            </div>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="text-lg font-semibold">
                Strategien nach Aufgabenklasse (nur reale Missionen)
              </h2>
              <p className="mt-1 text-xs text-white/50">
                Vergleiche nur bei hinreichend ähnlichen Aufgaben: gleiche
                Aufgabenklasse, Komplexität und gleicher Intent. Fehlende
                Messwerte bleiben leer und werden nicht geschätzt.
              </p>
              {data.strategies.length === 0 ? (
                <p className="mt-4 text-sm text-white/50">
                  Noch keine realen Outcomes erfasst. Schließe Missionen ab oder
                  bewerte sie, um den Lernkreislauf zu starten.
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="text-xs uppercase tracking-wider text-white/40">
                      <tr>
                        <th className="pb-2 pr-4">Gruppe</th>
                        <th className="pb-2 pr-4">Variante / Strategie</th>
                        <th className="pb-2 pr-4">N</th>
                        <th className="pb-2 pr-4">Erfolge / Fehler</th>
                        <th className="pb-2 pr-4">Erfolgsquote (95-%-KI)</th>
                        <th className="pb-2 pr-4">Ø Qualität</th>
                        <th className="pb-2 pr-4">Ø Kosten</th>
                        <th className="pb-2">Datenqualität</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {data.strategies.map((strategy) => (
                        <tr key={`${strategy.task_class}-${strategy.complexity}-${strategy.intent}-${strategy.strategy_key}`}>
                          <td className="py-3 pr-4 align-top text-xs text-white/60">
                            {strategy.task_class} / {strategy.complexity} /{" "}
                            {strategy.intent}
                          </td>
                          <td className="py-3 pr-4 align-top">
                            <p className="font-medium">
                              {VARIANT_LABELS[strategy.variant] ?? strategy.variant}
                            </p>
                            <p className="text-xs text-white/45">
                              {strategy.label}
                            </p>
                          </td>
                          <td className="py-3 pr-4 align-top">{strategy.n}</td>
                          <td className="py-3 pr-4 align-top">
                            {strategy.successes} / {strategy.failures}
                          </td>
                          <td className="py-3 pr-4 align-top">
                            {formatPercent(strategy.success_rate)}
                            <span className="block text-xs text-white/45">
                              {strategy.success_rate_wilson_low !== null &&
                              strategy.success_rate_wilson_high !== null
                                ? `[${formatPercent(strategy.success_rate_wilson_low)}; ${formatPercent(strategy.success_rate_wilson_high)}]`
                                : "—"}
                            </span>
                            {strategy.message ? (
                              <span className="mt-1 block text-xs text-amber-200">
                                {strategy.message}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-3 pr-4 align-top">
                            {formatNumber(strategy.avg_quality)}
                          </td>
                          <td className="py-3 pr-4 align-top">
                            {formatCost(strategy.avg_cost_eur)}
                          </td>
                          <td className="py-3 align-top text-xs">
                            {strategy.data_quality.level} (
                            {formatNumber(strategy.data_quality.score)})
                            {strategy.data_quality.missing_fields.length > 0 ? (
                              <span className="block text-white/45">
                                fehlend:{" "}
                                {strategy.data_quality.missing_fields.join(", ")}
                              </span>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="text-lg font-semibold">
                Strategievergleiche (gemessen)
              </h2>
              {data.comparisons.length === 0 ? (
                <p className="mt-3 text-sm text-white/50">
                  {data.summary.message ??
                    "Noch keine vergleichbaren Strategien für dieselbe Aufgabenklasse vorhanden."}
                </p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {data.comparisons.map((comparison) => (
                    <li
                      key={`${comparison.comparison_group.task_class}-${comparison.comparison_group.complexity}-${comparison.comparison_group.intent}-${comparison.candidate.strategy_key}-${comparison.baseline.strategy_key}`}
                      className="rounded-xl border border-violet-300/10 bg-white/5 p-4 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium">
                          {comparison.comparison_group.task_class} /{" "}
                          {comparison.comparison_group.complexity} /{" "}
                          {comparison.comparison_group.intent}
                        </p>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${
                            comparison.verdict === "candidate_better"
                              ? "border-emerald-300/30 bg-emerald-500/10 text-emerald-200"
                              : comparison.verdict === "baseline_better"
                                ? "border-red-300/30 bg-red-500/10 text-red-200"
                                : "border-white/20 bg-white/5 text-white/60"
                          }`}
                        >
                          {VERDICT_LABELS[comparison.verdict] ?? comparison.verdict}
                        </span>
                      </div>
                      <p className="mt-2 text-white/70">{comparison.message}</p>
                      <p className="mt-2 text-xs text-white/50">
                        Kandidat{" "}
                        {VARIANT_LABELS[comparison.candidate.variant] ??
                          comparison.candidate.variant}{" "}
                        (n={comparison.candidate.n},{" "}
                        {formatPercent(comparison.candidate.success_rate)}) vs.
                        Baseline{" "}
                        {VARIANT_LABELS[comparison.baseline.variant] ??
                          comparison.baseline.variant}{" "}
                        (n={comparison.baseline.n},{" "}
                        {formatPercent(comparison.baseline.success_rate)}). Delta
                        Erfolgsquote:{" "}
                        {comparison.deltas.success_rate !== null
                          ? `${(comparison.deltas.success_rate * 100).toFixed(1)} Prozentpunkte`
                          : "nicht verfügbar"}
                        .
                      </p>
                      <p className="mt-1 text-xs text-white/40">
                        Kriterien: mind. {comparison.criteria.min_candidate_samples}{" "}
                        Kandidat / {comparison.criteria.min_baseline_samples}{" "}
                        Baseline, Vorsprung ≥{" "}
                        {(comparison.criteria.min_success_rate_improvement * 100).toFixed(0)}{" "}
                        Prozentpunkte, Konfidenzniveau{" "}
                        {(comparison.criteria.confidence_level * 100).toFixed(0)} %.
                      </p>
                      {comparison.reasons.length > 0 ? (
                        <ul className="mt-2 space-y-1 text-xs text-white/50">
                          {comparison.reasons.map((reason, index) => (
                            <li key={index}>• {reason}</li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="text-lg font-semibold">
                Experiment Engine – synthetischer Offline-Benchmark
              </h2>
              <p className="mt-1 text-xs text-white/50">
                Deterministisch, offline, ohne externe Aktionen oder
                kostenpflichtige Aufrufe. Ergebnisse sind ausdrücklich
                „simuliert“ und fließen nie in produktive Kennzahlen ein.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <label className="text-xs text-white/60">
                  Aufgabenklasse
                  <input
                    value={expTaskClass}
                    onChange={(event) => setExpTaskClass(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                  />
                </label>
                <label className="text-xs text-white/60">
                  Komplexität
                  <select
                    value={expComplexity}
                    onChange={(event) => setExpComplexity(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-violet-300/20 bg-[#150F35] px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                  >
                    {COMPLEXITIES.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-white/60">
                  Intent
                  <select
                    value={expIntent}
                    onChange={(event) => setExpIntent(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-violet-300/20 bg-[#150F35] px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                  >
                    {INTENTS.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-white/60">
                  Kandidatenvariante
                  <select
                    value={expCandidate}
                    onChange={(event) => setExpCandidate(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-violet-300/20 bg-[#150F35] px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                  >
                    {VARIANTS.map((value) => (
                      <option key={value} value={value}>
                        {VARIANT_LABELS[value] ?? value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-white/60">
                  Baseline
                  <select
                    value={expBaseline}
                    onChange={(event) => setExpBaseline(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-violet-300/20 bg-[#150F35] px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                  >
                    {VARIANTS.map((value) => (
                      <option key={value} value={value}>
                        {VARIANT_LABELS[value] ?? value}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                type="button"
                onClick={runExperiment}
                disabled={expRunning}
                className="mt-4 rounded-lg border border-violet-300/30 bg-violet-500/20 px-4 py-2 text-sm font-medium text-violet-100 transition hover:bg-violet-500/30 disabled:opacity-50"
              >
                {expRunning
                  ? "Benchmark läuft (offline) …"
                  : "Synthetischen Benchmark ausführen"}
              </button>

              {data.experiments.length > 0 ? (
                <ul className="mt-5 space-y-2">
                  {data.experiments.map((experiment) => (
                    <li
                      key={experiment.id}
                      className="rounded-xl border border-sky-300/15 bg-sky-500/5 p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium">{experiment.name}</p>
                        <span className="rounded-full border border-sky-300/30 bg-sky-500/10 px-2 py-0.5 text-[11px] uppercase tracking-wide text-sky-200">
                          synthetisch · simuliert
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-white/60">
                        {experiment.case_count} Testfälle · Baseline{" "}
                        {formatNumber(experiment.baseline_score, 3)} · Kandidat{" "}
                        {formatNumber(experiment.candidate_score, 3)} · Status{" "}
                        {experiment.status} · {formatDateTime(experiment.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="text-lg font-semibold">
                Policy Controller – Kandidaten & Freigaben
              </h2>
              <p className="mt-1 text-xs text-white/50">
                Evidenz → Baseline → Kriterien → Kandidat → ausdrückliche
                Nutzerfreigabe → Übernahme → Monitoring → Rollback. Die
                Learning Engine darf ausschließlich die Planvariante ändern;
                Sicherheits-, Kosten-, Datenschutz- und Freigaberegeln bleiben
                unverändert. Keine automatische Freigabe durch das Modell.
              </p>
              {data.candidates.length === 0 ? (
                <p className="mt-4 text-sm text-white/50">
                  Noch keine Strategie-Kandidaten. Starte einen Benchmark oder
                  führe einen Messvergleich realer Outcomes durch.
                </p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {data.candidates.map((candidate) => (
                    <li
                      key={candidate.id}
                      className="rounded-xl border border-violet-300/10 bg-white/5 p-4 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium">
                            {candidate.label}
                          </p>
                          <p className="mt-1 text-xs text-white/50">
                            {candidate.task_class} / {candidate.complexity} /{" "}
                            {candidate.intent} · Variante{" "}
                            {VARIANT_LABELS[candidate.variant] ?? candidate.variant}{" "}
                            · Evidenz {candidate.evidence_level} · erstellt{" "}
                            {formatDateTime(candidate.created_at)}
                          </p>
                        </div>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${
                            candidate.status === "approved_active"
                              ? "border-emerald-300/30 bg-emerald-500/10 text-emerald-200"
                              : candidate.status === "recommended"
                                ? "border-violet-300/30 bg-violet-500/15 text-violet-100"
                                : candidate.status === "rejected"
                                  ? "border-red-300/30 bg-red-500/10 text-red-200"
                                  : "border-white/20 bg-white/5 text-white/60"
                          }`}
                        >
                          {CANDIDATE_STATUS_LABELS[candidate.status] ??
                            candidate.status}
                        </span>
                      </div>

                      {candidate.monitoring ? (
                        <p
                          className={`mt-2 text-xs ${
                            candidate.monitoring.status === "regression"
                              ? "text-red-200"
                              : candidate.monitoring.status === "stable"
                                ? "text-emerald-200"
                                : "text-amber-200"
                          }`}
                        >
                          Monitoring: {candidate.monitoring.message} (n=
                          {candidate.monitoring.n})
                        </p>
                      ) : null}
                      {candidate.rollback_reason ? (
                        <p className="mt-2 text-xs text-white/50">
                          Rollback-Grund: {candidate.rollback_reason}
                        </p>
                      ) : null}

                      {candidate.status === "recommended" ||
                      candidate.status === "candidate" ? (
                        confirmingId === candidate.id ? (
                          <div className="mt-3 rounded-lg border border-amber-300/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                            <p>
                              Verbindliche Freigabe für zukünftige Missionen der
                              Gruppe {candidate.task_class}/{candidate.complexity}/
                              {candidate.intent} mit Planvariante{" "}
                              {VARIANT_LABELS[candidate.variant] ?? candidate.variant}.
                              Evidenzniveau: {candidate.evidence_level}
                              {candidate.evidence_level === "simulated"
                                ? " (simulierter Benchmark, nicht empirisch an realen Missionen gemessen)"
                                : ""}
                              . Regeln bleiben unverändert.
                            </p>
                            <div className="mt-2 flex gap-2">
                              <button
                                type="button"
                                onClick={() => approveCandidate(candidate.id)}
                                disabled={actionBusy === candidate.id}
                                className="rounded-lg border border-emerald-300/30 bg-emerald-500/20 px-3 py-1.5 font-medium text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
                              >
                                {actionBusy === candidate.id
                                  ? "Wird freigegeben …"
                                  : "Ja, ausdrücklich freigeben"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmingId(null)}
                                className="rounded-lg border border-white/20 bg-white/5 px-3 py-1.5 text-white/70 hover:bg-white/10"
                              >
                                Abbrechen
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmingId(candidate.id)}
                            className="mt-3 rounded-lg border border-violet-300/30 bg-violet-500/20 px-3 py-1.5 text-xs font-medium text-violet-100 hover:bg-violet-500/30"
                          >
                            Freigabe prüfen
                          </button>
                        )
                      ) : null}

                      {candidate.status === "approved_active" ? (
                        <div className="mt-3 flex flex-wrap items-end gap-2">
                          <label className="flex-1 text-xs text-white/60">
                            Rollback-Grund (optional)
                            <input
                              value={rollbackReasons[candidate.id] ?? ""}
                              onChange={(event) =>
                                setRollbackReasons((previous) => ({
                                  ...previous,
                                  [candidate.id]: event.target.value,
                                }))
                              }
                              placeholder="z. B. Ergebnisse verschlechtert sich"
                              className="mt-1 w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1.5 text-sm text-white outline-none focus:border-violet-400"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => rollbackCandidate(candidate.id)}
                            disabled={actionBusy === candidate.id}
                            className="rounded-lg border border-red-300/30 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-100 hover:bg-red-500/25 disabled:opacity-50"
                          >
                            {actionBusy === candidate.id
                              ? "Rollback läuft …"
                              : "Rollback"}
                          </button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="text-lg font-semibold">Learning Memory</h2>
              <p className="mt-1 text-xs text-white/50">
                Erkenntnisse mit Herkunft, Evidenz, Gültigkeit und Version.
                Keine automatische Übertragung zwischen Konten. Widersprüche
                werden markiert und bleiben nachvollziehbar.
              </p>
              {data.insights.length === 0 ? (
                <p className="mt-4 text-sm text-white/50">
                  Noch keine Erkenntnisse gespeichert.
                </p>
              ) : (
                <ul className="mt-4 space-y-2">
                  {data.insights.slice(0, 30).map((insight) => (
                    <li
                      key={insight.id}
                      className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{insight.title}</span>
                        <span className="rounded-full border border-violet-300/20 bg-violet-500/10 px-2 py-0.5 text-[11px] text-violet-200">
                          {INSIGHT_KIND_LABELS[insight.kind] ?? insight.kind}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] ${
                            insight.data_origin === "synthetic"
                              ? "border-sky-300/30 bg-sky-500/10 text-sky-200"
                              : "border-emerald-300/25 bg-emerald-500/10 text-emerald-200"
                          }`}
                        >
                          {insight.data_origin === "synthetic"
                            ? "synthetisch/simuliert"
                            : "real"}
                        </span>
                        <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] text-white/60">
                          {INSIGHT_STATUS_LABELS[insight.status] ?? insight.status} ·
                          v{insight.version} · Evidenz {insight.evidence_level}
                        </span>
                        {insight.contradiction_flag ? (
                          <span className="rounded-full border border-amber-300/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">
                            Widerspruch markiert
                          </span>
                        ) : null}
                        {insight.expired ? (
                          <span className="rounded-full border border-red-300/30 bg-red-500/10 px-2 py-0.5 text-[11px] text-red-200">
                            abgelaufen
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-2 text-white/70">{insight.statement}</p>
                      <p className="mt-1 text-xs text-white/40">
                        Herkunft: {insight.origin} · Vertrauen:{" "}
                        {insight.trust_level} · gültig ab{" "}
                        {formatDateTime(insight.valid_from)}
                        {insight.recheck_at
                          ? ` · Prüfung empfohlen ${formatDateTime(insight.recheck_at)}`
                          : ""}
                        {insight.expires_at
                          ? ` · gültig bis ${formatDateTime(insight.expires_at)}`
                          : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="text-lg font-semibold">
                Letzte reale Outcomes (Outcome Ledger)
              </h2>
              <p className="mt-1 text-xs text-white/50">
                Append-only, revisioniert: Feedback erzeugt eine neue Revision,
                ältere Revisionen bleiben erhalten (Auswertungen zählen je
                Mission nur die höchste Revision).
              </p>
              {data.outcomes_recent.length === 0 ? (
                <p className="mt-4 text-sm text-white/50">
                  Noch keine Ledger-Einträge vorhanden.
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[860px] text-left text-sm">
                    <thead className="text-xs uppercase tracking-wider text-white/40">
                      <tr>
                        <th className="pb-2 pr-4">Mission / Revision</th>
                        <th className="pb-2 pr-4">Gruppe</th>
                        <th className="pb-2 pr-4">Variante</th>
                        <th className="pb-2 pr-4">Status</th>
                        <th className="pb-2 pr-4">Qualität</th>
                        <th className="pb-2 pr-4">Kosten</th>
                        <th className="pb-2 pr-4">Dauer</th>
                        <th className="pb-2 pr-4">Retries / Nacharbeit</th>
                        <th className="pb-2">Dimensionen gemessen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {data.outcomes_recent.map((outcome) => {
                        const dimEntries = Object.entries(outcome.dimensions);
                        const measuredCount = dimEntries.filter(
                          ([, value]) => value.measured
                        ).length;
                        return (
                          <tr key={outcome.id}>
                            <td className="py-3 pr-4 align-top text-xs text-white/60">
                              <span className="font-mono">
                                {outcome.mission_id.slice(0, 8)}
                              </span>{" "}
                              · r{outcome.revision}
                              <span className="block text-white/40">
                                {formatDateTime(outcome.created_at)}
                              </span>
                            </td>
                            <td className="py-3 pr-4 align-top text-xs text-white/60">
                              {outcome.task_class} / {outcome.complexity} /{" "}
                              {outcome.intent}
                            </td>
                            <td className="py-3 pr-4 align-top">
                              {VARIANT_LABELS[outcome.strategy_variant] ??
                                outcome.strategy_variant}
                              {outcome.learning_candidate_id ? (
                                <span className="block text-xs text-violet-300">
                                  Kandidat aktiv
                                </span>
                              ) : null}
                            </td>
                            <td className="py-3 pr-4 align-top">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-xs ${
                                  outcome.success
                                    ? "border-emerald-300/30 bg-emerald-500/10 text-emerald-200"
                                    : "border-red-300/30 bg-red-500/10 text-red-200"
                                }`}
                              >
                                {outcome.outcome_status}
                              </span>
                            </td>
                            <td className="py-3 pr-4 align-top">
                              {formatNumber(outcome.quality_score)}
                            </td>
                            <td className="py-3 pr-4 align-top">
                              {formatCost(outcome.cost_eur)}
                            </td>
                            <td className="py-3 pr-4 align-top">
                              {outcome.duration_ms} ms
                            </td>
                            <td className="py-3 pr-4 align-top">
                              {outcome.retries} / {outcome.rework_count} /
                              Korrekturen {outcome.user_correction_count}
                            </td>
                            <td className="py-3 align-top text-xs text-white/60">
                              {measuredCount} / {dimEntries.length || 10}
                              {dimEntries
                                .filter(([, value]) => !value.measured)
                                .map(([key]) => key)
                                .slice(0, 3)
                                .join(", ") ? (
                                <span className="block text-white/40">
                                  offen:{" "}
                                  {dimEntries
                                    .filter(([, value]) => !value.measured)
                                    .map(([key]) => key)
                                    .slice(0, 3)
                                    .join(", ")}
                                </span>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        ) : null}
      </section>
    </main>
  );
}
