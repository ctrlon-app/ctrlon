"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";
import { ACTION_TYPES, COST_MODES, type ActionType, type CostMode } from "@/lib/missions/types";

interface TemplateStep {
  title: string;
  action_type: ActionType;
  instructions?: string;
}

interface TemplateRow {
  id: string;
  name: string;
  description: string;
  task_type: string;
  goal_template: string;
  cost_mode: string;
  steps_json: TemplateStep[] | null;
  is_active: boolean;
  updated_at: string;
}

const ACTION_LABELS: Record<string, string> = {
  analyze: "Analyse",
  plan: "Planung",
  select_model: "Modellwahl",
  read_document: "Dokument lesen",
  generate_result: "Ergebnis erzeugen",
  web_search: "Websuche",
  modify_data: "Daten ändern",
  send_email: "E-Mail senden",
  paid_service: "Kostenpflichtiger Dienst",
  enable_integration: "Integration aktivieren",
};

const COST_MODE_LABELS: Record<string, string> = {
  free_only: "Nur kostenfrei",
  byok_only: "Nur BYOK",
  user_approved_paid: "Kostenpflichtig mit Freigabe",
};

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("de-DE", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function TemplatesPage() {
  const router = useRouter();
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [taskType, setTaskType] = useState("general");
  const [costMode, setCostMode] = useState<CostMode>("free_only");
  const [goalTemplate, setGoalTemplate] = useState("");
  const [steps, setSteps] = useState<TemplateStep[]>([
    { title: "", action_type: "analyze", instructions: "" },
  ]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/templates", {
        headers: { Accept: "application/json" },
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Vorlagen konnten nicht geladen werden."
        );
      }
      setTemplates(payload.templates ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Vorlagen konnten nicht geladen werden."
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

  function updateStep(index: number, patch: Partial<TemplateStep>) {
    setSteps((current) =>
      current.map((step, i) => (i === index ? { ...step, ...patch } : step))
    );
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setBusy("create");
    setError(null);
    setNotice(null);
    try {
      const cleanSteps = steps
        .filter((step) => step.title.trim().length > 0)
        .map((step) => ({
          title: step.title.trim(),
          action_type: step.action_type,
          instructions: step.instructions?.trim() ?? "",
        }));
      const res = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          task_type: taskType.trim() || "general",
          goal_template: goalTemplate.trim(),
          cost_mode: costMode,
          steps: cleanSteps,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Vorlage konnte nicht erstellt werden."
        );
      }
      setName("");
      setDescription("");
      setGoalTemplate("");
      setSteps([{ title: "", action_type: "analyze", instructions: "" }]);
      setNotice("Vorlage gespeichert.");
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Vorlage konnte nicht erstellt werden."
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleApply(template: TemplateRow) {
    setBusy(`apply-${template.id}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/templates/${template.id}/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Vorlage konnte nicht angewendet werden."
        );
      }
      router.push("/app/missions");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Vorlage konnte nicht angewendet werden."
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete(template: TemplateRow) {
    if (!window.confirm(`Vorlage "${template.name}" wirklich löschen?`)) return;
    setBusy(`delete-${template.id}`);
    setError(null);
    try {
      const res = await fetch(`/api/templates/${template.id}`, {
        method: "DELETE",
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Vorlage konnte nicht gelöscht werden."
        );
      }
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Vorlage konnte nicht gelöscht werden."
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
            Wiederverwendbar
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Deine{" "}
            <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
              Vorlagen
            </span>
          </h1>
          <p className="mt-2 text-sm text-white/60">
            Speichere wiederkehrende Missionen als Vorlage und starte neue
            Missionen mit vordefiniertem Ziel und Plan.
          </p>
        </div>

        {error ? (
          <div role="alert" className="mb-6 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="mb-6 rounded-xl border border-emerald-300/30 bg-emerald-500/10 p-4 text-sm text-emerald-200">
            {notice}
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
            <h2 className="mb-4 text-lg font-semibold">Neue Vorlage</h2>
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label htmlFor="template-name" className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                  Name
                </label>
                <input
                  id="template-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={160}
                  required
                  className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                />
              </div>
              <div>
                <label htmlFor="template-description" className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                  Beschreibung (optional)
                </label>
                <input
                  id="template-description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  maxLength={2000}
                  className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                />
              </div>
              <div>
                <label htmlFor="template-goal" className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                  Ziel-Vorlage
                </label>
                <textarea
                  id="template-goal"
                  value={goalTemplate}
                  onChange={(event) => setGoalTemplate(event.target.value)}
                  rows={3}
                  minLength={3}
                  maxLength={4000}
                  required
                  className="w-full resize-y rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="template-task-type" className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                    Aufgabentyp
                  </label>
                  <input
                    id="template-task-type"
                    value={taskType}
                    onChange={(event) => setTaskType(event.target.value)}
                    maxLength={80}
                    className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                  />
                </div>
                <div>
                  <label htmlFor="template-cost-mode" className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                    Kostenmodus
                  </label>
                  <select
                    id="template-cost-mode"
                    value={costMode}
                    onChange={(event) => setCostMode(event.target.value as CostMode)}
                    className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                  >
                    {COST_MODES.map((mode) => (
                      <option key={mode} value={mode} className="bg-[#0F0A26]">
                        {COST_MODE_LABELS[mode] ?? mode}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs uppercase tracking-wider text-violet-300/70">
                    Schritte (optional)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSteps((current) => [
                        ...current,
                        { title: "", action_type: "analyze", instructions: "" },
                      ])
                    }
                    className="text-xs text-violet-300 underline hover:text-violet-200"
                  >
                    Schritt hinzufügen
                  </button>
                </div>
                <div className="space-y-3">
                  {steps.map((step, index) => (
                    <div key={index} className="rounded-xl border border-violet-300/15 bg-white/5 p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs text-white/50">Schritt {index + 1}</span>
                        {steps.length > 1 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setSteps((current) => current.filter((_, i) => i !== index))
                            }
                            className="text-xs text-rose-300 underline hover:text-rose-200"
                          >
                            Entfernen
                          </button>
                        ) : null}
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          value={step.title}
                          onChange={(event) => updateStep(index, { title: event.target.value })}
                          placeholder="Titel"
                          aria-label={`Titel Schritt ${index + 1}`}
                          className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                        />
                        <select
                          value={step.action_type}
                          onChange={(event) =>
                            updateStep(index, { action_type: event.target.value as ActionType })
                          }
                          aria-label={`Aktion Schritt ${index + 1}`}
                          className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                        >
                          {ACTION_TYPES.map((action) => (
                            <option key={action} value={action} className="bg-[#0F0A26]">
                              {ACTION_LABELS[action] ?? action}
                            </option>
                          ))}
                        </select>
                        <input
                          value={step.instructions ?? ""}
                          onChange={(event) => updateStep(index, { instructions: event.target.value })}
                          placeholder="Anweisung (optional)"
                          aria-label={`Anweisung Schritt ${index + 1}`}
                          className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400 sm:col-span-2"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy !== null || !name.trim() || goalTemplate.trim().length < 3}
                className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
              >
                {busy === "create" ? "Wird gespeichert…" : "Vorlage speichern"}
              </button>
            </form>
          </section>

          <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
            <h2 className="mb-4 text-lg font-semibold">Gespeicherte Vorlagen</h2>
            {loading ? (
              <p className="text-sm text-white/50">Vorlagen werden geladen …</p>
            ) : templates.length === 0 ? (
              <p className="text-sm text-white/50">
                Noch keine Vorlagen vorhanden. Speichere links deine erste Vorlage.
              </p>
            ) : (
              <ul className="space-y-3">
                {templates.map((template) => {
                  const stepList = template.steps_json ?? [];
                  return (
                    <li key={template.id} className="rounded-xl border border-violet-300/15 bg-white/5 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-white">{template.name}</p>
                          {template.description ? (
                            <p className="mt-1 text-xs text-white/60">{template.description}</p>
                          ) : null}
                        </div>
                        {!template.is_active ? (
                          <span className="rounded-full border border-white/20 bg-white/5 px-2 py-0.5 text-[11px] text-white/50">
                            Inaktiv
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-2 line-clamp-2 text-sm text-white/70">
                        {template.goal_template}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-white/50">
                        <span>Aufgabentyp: {template.task_type}</span>
                        <span>{stepList.length} Schritte</span>
                        <span>{formatDateTime(template.updated_at)}</span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleApply(template)}
                          disabled={busy !== null}
                          className="rounded-lg bg-gradient-to-r from-violet-500 to-fuchsia-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
                        >
                          {busy === `apply-${template.id}` ? "Wird erstellt…" : "Mission aus Vorlage erstellen"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(template)}
                          disabled={busy !== null}
                          className="rounded-lg border border-rose-300/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-40"
                        >
                          Löschen
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <Link href="/app/missions" className="mt-4 inline-block text-xs text-violet-300 underline hover:text-violet-200">
              Zu den Missionen
            </Link>
          </section>
        </div>
      </section>
    </main>
  );
}
