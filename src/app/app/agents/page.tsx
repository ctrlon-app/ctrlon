"use client";

import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";

interface AgentDefinition {
  id: string | null;
  key: string;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  capabilities: string[];
  preferredModelSlug: string | null;
  isBuiltin: boolean;
  isActive: boolean;
  permissions: { canUseTools: string[]; requiresApprovalFor: string[] };
}

interface AgentRow {
  id: string;
  key: string;
  name: string;
  role: string;
  description: string;
  system_prompt: string;
  capabilities: string[] | null;
  preferred_model_slug: string | null;
  permissions_json: Record<string, unknown> | null;
  is_active: boolean;
  version?: number;
  created_at: string;
  updated_at: string;
}

interface AgentForm {
  key: string;
  name: string;
  role: string;
  description: string;
  system_prompt: string;
  capabilities: string;
  preferred_model_slug: string;
  is_active: boolean;
}

function emptyForm(): AgentForm {
  return {
    key: "",
    name: "",
    role: "custom",
    description: "",
    system_prompt: "",
    capabilities: "",
    preferred_model_slug: "",
    is_active: true,
  };
}

function formFromRow(row: AgentRow): AgentForm {
  return {
    key: row.key,
    name: row.name,
    role: row.role,
    description: row.description,
    system_prompt: row.system_prompt,
    capabilities: (row.capabilities ?? []).join(", "),
    preferred_model_slug: row.preferred_model_slug ?? "",
    is_active: row.is_active,
  };
}

function parseCapabilities(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export default function AgentsPage() {
  const [builtin, setBuiltin] = useState<AgentDefinition[]>([]);
  const [custom, setCustom] = useState<AgentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<AgentForm>(emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<AgentForm>(emptyForm());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/agents", {
        headers: { Accept: "application/json" },
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Agenten konnten nicht geladen werden."
        );
      }
      setBuiltin(payload.builtin ?? []);
      setCustom(payload.custom ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Agenten konnten nicht geladen werden."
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

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setBusy("create");
    setError(null);
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: form.key.trim(),
          name: form.name.trim(),
          role: form.role.trim() || "custom",
          description: form.description.trim(),
          system_prompt: form.system_prompt.trim(),
          capabilities: parseCapabilities(form.capabilities),
          preferred_model_slug: form.preferred_model_slug.trim() || null,
          is_active: form.is_active,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Agent konnte nicht erstellt werden."
        );
      }
      setForm(emptyForm());
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Agent konnte nicht erstellt werden."
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleUpdate(id: string) {
    setBusy(`update-${id}`);
    setError(null);
    try {
      const res = await fetch(`/api/agents/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editForm.name.trim(),
          role: editForm.role.trim() || "custom",
          description: editForm.description.trim(),
          system_prompt: editForm.system_prompt.trim(),
          capabilities: parseCapabilities(editForm.capabilities),
          preferred_model_slug: editForm.preferred_model_slug.trim() || null,
          is_active: editForm.is_active,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Agent konnte nicht aktualisiert werden."
        );
      }
      setEditingId(null);
      await load();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Agent konnte nicht aktualisiert werden."
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleToggle(row: AgentRow) {
    setBusy(`toggle-${row.id}`);
    setError(null);
    try {
      const res = await fetch(`/api/agents/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !row.is_active }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Agent konnte nicht aktualisiert werden."
        );
      }
      await load();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Agent konnte nicht aktualisiert werden."
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete(row: AgentRow) {
    if (!window.confirm(`Agent "${row.name}" wirklich löschen?`)) return;
    setBusy(`delete-${row.id}`);
    setError(null);
    try {
      const res = await fetch(`/api/agents/${row.id}`, { method: "DELETE" });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Agent konnte nicht gelöscht werden."
        );
      }
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Agent konnte nicht gelöscht werden."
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
            Orchestrierung
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Deine{" "}
            <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
              Agenten
            </span>
          </h1>
          <p className="mt-2 text-sm text-white/60">
            Eingebaute Rollen für Planung, Recherche, Analyse, Text und
            Automatisierung – plus eigene Agenten.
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

        <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
          <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
            <h2 className="mb-4 text-lg font-semibold">Neuer Agent</h2>
            <form onSubmit={handleCreate} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                  Schlüssel
                </label>
                <input
                  value={form.key}
                  onChange={(e) => setForm({ ...form, key: e.target.value })}
                  placeholder="z. B. steuer-berater"
                  className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                />
                <p className="mt-1 text-[11px] text-white/40">
                  Kleinbuchstaben, Zahlen, Bindestriche. Nicht reserviert durch
                  eingebaute Agenten.
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                  Name
                </label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                    Rolle
                  </label>
                  <input
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value })}
                    className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                    Bevorzugtes Modell
                  </label>
                  <input
                    value={form.preferred_model_slug}
                    onChange={(e) =>
                      setForm({ ...form, preferred_model_slug: e.target.value })
                    }
                    placeholder="optional"
                    className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                  Beschreibung
                </label>
                <input
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                  System-Prompt
                </label>
                <textarea
                  value={form.system_prompt}
                  onChange={(e) =>
                    setForm({ ...form, system_prompt: e.target.value })
                  }
                  rows={4}
                  className="w-full resize-y rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                  Fähigkeiten (kommagetrennt)
                </label>
                <input
                  value={form.capabilities}
                  onChange={(e) =>
                    setForm({ ...form, capabilities: e.target.value })
                  }
                  placeholder="analyze, generate_result"
                  className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-white/60">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) =>
                    setForm({ ...form, is_active: e.target.checked })
                  }
                  className="h-4 w-4 accent-violet-500"
                />
                Aktiv
              </label>
              <button
                type="submit"
                disabled={busy !== null || !form.key.trim() || !form.name.trim()}
                className="w-full rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-5 py-2.5 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
              >
                {busy === "create" ? "Wird erstellt…" : "Agent erstellen"}
              </button>
            </form>
          </section>

          <div className="space-y-6">
            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-4 text-lg font-semibold">Eingebaute Agenten</h2>
              <div className="space-y-3">
                {builtin.map((agent) => (
                  <div
                    key={agent.key}
                    className="rounded-xl border border-violet-300/10 bg-white/5 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">{agent.name}</p>
                      <span className="text-xs text-white/40">{agent.key}</span>
                    </div>
                    <p className="mt-1 text-sm text-white/60">
                      {agent.description}
                    </p>
                    <p className="mt-2 text-xs text-white/40">
                      Fähigkeiten: {agent.capabilities.join(", ") || "—"}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-4 text-lg font-semibold">Eigene Agenten</h2>
              {loading ? (
                <p className="text-sm text-white/50">Agenten werden geladen …</p>
              ) : custom.length === 0 ? (
                <p className="text-sm text-white/50">
                  Noch keine eigenen Agenten angelegt.
                </p>
              ) : (
                <div className="space-y-3">
                  {custom.map((agent) => (
                    <div
                      key={agent.id}
                      className="rounded-xl border border-violet-300/15 bg-white/5 p-4"
                    >
                      {editingId === agent.id ? (
                        <div className="space-y-3">
                          <input
                            value={editForm.name}
                            onChange={(e) =>
                              setEditForm({ ...editForm, name: e.target.value })
                            }
                            placeholder="Name"
                            className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                          />
                          <div className="grid gap-3 sm:grid-cols-2">
                            <input
                              value={editForm.role}
                              onChange={(e) =>
                                setEditForm({ ...editForm, role: e.target.value })
                              }
                              placeholder="Rolle"
                              className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                            />
                            <input
                              value={editForm.preferred_model_slug}
                              onChange={(e) =>
                                setEditForm({
                                  ...editForm,
                                  preferred_model_slug: e.target.value,
                                })
                              }
                              placeholder="Bevorzugtes Modell"
                              className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                            />
                          </div>
                          <input
                            value={editForm.description}
                            onChange={(e) =>
                              setEditForm({
                                ...editForm,
                                description: e.target.value,
                              })
                            }
                            placeholder="Beschreibung"
                            className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                          />
                          <textarea
                            value={editForm.system_prompt}
                            onChange={(e) =>
                              setEditForm({
                                ...editForm,
                                system_prompt: e.target.value,
                              })
                            }
                            rows={4}
                            className="w-full resize-y rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                          />
                          <input
                            value={editForm.capabilities}
                            onChange={(e) =>
                              setEditForm({
                                ...editForm,
                                capabilities: e.target.value,
                              })
                            }
                            placeholder="Fähigkeiten (kommagetrennt)"
                            className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                          />
                          <label className="flex items-center gap-2 text-xs text-white/60">
                            <input
                              type="checkbox"
                              checked={editForm.is_active}
                              onChange={(e) =>
                                setEditForm({
                                  ...editForm,
                                  is_active: e.target.checked,
                                })
                              }
                              className="h-4 w-4 accent-violet-500"
                            />
                            Aktiv
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleUpdate(agent.id)}
                              disabled={busy !== null}
                              className="rounded-lg bg-gradient-to-r from-violet-500 to-fuchsia-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                            >
                              {busy === `update-${agent.id}`
                                ? "Speichert…"
                                : "Speichern"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1.5 text-xs text-violet-200"
                            >
                              Abbrechen
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-medium">{agent.name}</p>
                            <span className="text-xs text-white/40">
                              {agent.key} · Version {agent.version ?? 1} ·{" "}
                              {agent.is_active ? "Aktiv" : "Inaktiv"}
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-white/60">
                            {agent.description || "Keine Beschreibung"}
                          </p>
                          <p className="mt-2 text-xs text-white/40">
                            Fähigkeiten:{" "}
                            {(agent.capabilities ?? []).join(", ") || "—"}
                            {agent.preferred_model_slug
                              ? ` · Modell: ${agent.preferred_model_slug}`
                              : ""}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(agent.id);
                                setEditForm(formFromRow(agent));
                              }}
                              className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1.5 text-xs text-violet-200"
                            >
                              Bearbeiten
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggle(agent)}
                              disabled={busy !== null}
                              className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1.5 text-xs text-violet-200 disabled:opacity-40"
                            >
                              {agent.is_active ? "Deaktivieren" : "Aktivieren"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(agent)}
                              disabled={busy !== null}
                              className="rounded-lg border border-rose-300/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200 disabled:opacity-40"
                            >
                              Löschen
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </section>
    </main>
  );
}
