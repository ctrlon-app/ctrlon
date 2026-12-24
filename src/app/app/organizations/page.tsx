"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AppHeader from "@/components/AppHeader";

interface Organization {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
  updated_at: string;
  members: Array<{
    user_id: string;
    role: "owner" | "admin" | "member";
    created_at: string;
    display_name: string | null;
  }>;
}

interface OrganizationResponse {
  organizations: Organization[];
}

const ROLE_LABELS: Record<string, string> = {
  owner: "Eigentümer",
  admin: "Admin",
  member: "Mitglied",
};

const ROLE_COLORS: Record<string, string> = {
  owner: "border-amber-300/30 bg-amber-500/10 text-amber-200",
  admin: "border-violet-300/30 bg-violet-500/10 text-violet-200",
  member: "border-white/20 bg-white/5 text-white/70",
};

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default function OrganizationsPage() {
  const [data, setData] = useState<OrganizationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  const [newOrgName, setNewOrgName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "member">("member");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/organizations", { headers: { Accept: "application/json" } });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error ?? "Organisationen konnten nicht geladen werden.");
      setData(payload as OrganizationResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Organisationen konnten nicht geladen werden.");
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- standard data fetching pattern
  useEffect(() => { load(); }, [load]);

  async function createOrganization() {
    if (!newOrgName.trim()) return;
    setActionBusy("create-org");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ name: newOrgName.trim() }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error ?? "Erstellung fehlgeschlagen.");
      setNewOrgName("");
      setNotice("Organisation erstellt.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erstellung fehlgeschlagen.");
    } finally {
      setActionBusy(null);
    }
  }

  async function deleteOrganization(orgId: string) {
    if (!confirm("Organisation wirklich löschen? Alle Daten werden entfernt.")) return;
    setActionBusy(`delete-${orgId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/organizations/${orgId}`, { method: "DELETE", headers: { Accept: "application/json" } });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error ?? "Löschen fehlgeschlagen.");
      setNotice("Organisation gelöscht.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Löschen fehlgeschlagen.");
    } finally {
      setActionBusy(null);
    }
  }

  async function inviteMember(orgId: string) {
    if (!inviteEmail.trim()) return;
    setActionBusy(`invite-${orgId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/organizations/${orgId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error ?? "Einladung fehlgeschlagen.");
      setInviteEmail("");
      setNotice(`Mitglied als ${ROLE_LABELS[inviteRole]} eingeladen.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Einladung fehlgeschlagen.");
    } finally {
      setActionBusy(null);
    }
  }

  async function updateMemberRole(orgId: string, userId: string, newRole: "admin" | "member") {
    setActionBusy(`role-${userId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/organizations/${orgId}/members/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ role: newRole }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error ?? "Aktualisierung fehlgeschlagen.");
      setNotice(`Rolle auf ${ROLE_LABELS[newRole]} geändert.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Aktualisierung fehlgeschlagen.");
    } finally {
      setActionBusy(null);
    }
  }

  async function removeMember(orgId: string, userId: string) {
    if (!confirm("Mitglied wirklich entfernen?")) return;
    setActionBusy(`remove-${userId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/organizations/${orgId}/members/${userId}`, { method: "DELETE", headers: { Accept: "application/json" } });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error ?? "Entfernen fehlgeschlagen.");
      setNotice("Mitglied entfernt.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Entfernen fehlgeschlagen.");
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
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">Organisationen</p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Teams und <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">Mitgliedschaften</span></h1>
            <p className="mt-2 max-w-2xl text-sm text-white/60">Verwalte Organisationen, lade Mitglieder ein und weise Rollen zu. Eigentümer haben volle Kontrolle, Admins können Mitglieder verwalten.</p>
          </div>
          <Link href="/app/command-center" className="text-xs text-violet-300 underline hover:text-violet-200">Zur Kommandozentrale</Link>
        </div>

        {error && <div role="alert" className="mb-6 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300">{error}</div>}
        {notice && <div role="status" className="mb-6 rounded-xl border border-emerald-300/30 bg-emerald-500/10 p-4 text-sm text-emerald-200">{notice}</div>}

        {loading && !data ? (
          <p className="text-sm text-white/50">Organisationen werden geladen …</p>
        ) : data ? (
          <div className="space-y-6">
            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="text-lg font-semibold">Neue Organisation</h2>
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="flex-1 min-w-[200px] text-xs text-white/60">
                  Name
                  <input
                    value={newOrgName}
                    onChange={(e) => setNewOrgName(e.target.value)}
                    placeholder="z. B. Mein Team"
                    className="mt-1 w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                  />
                </label>
                <button
                  type="button"
                  onClick={createOrganization}
                  disabled={actionBusy === "create-org" || !newOrgName.trim()}
                  className="rounded-lg border border-violet-300/30 bg-violet-500/20 px-4 py-2 text-sm font-medium text-violet-100 transition hover:bg-violet-500/30 disabled:opacity-50"
                >
                  {actionBusy === "create-org" ? "Wird erstellt …" : "Organisation erstellen"}
                </button>
              </div>
            </section>

            {data.organizations.length === 0 ? (
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-8 text-center">
                <p className="text-white/50">Noch keine Organisationen. Erstelle deine erste Organisation oben.</p>
              </div>
            ) : (
              <div className="space-y-6">
                {data.organizations.map((org) => (
                  <section key={org.id} className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <h3 className="text-lg font-semibold">{org.name}</h3>
                        <p className="mt-1 text-xs text-white/50">Erstellt {formatDateTime(org.created_at)} · {org.members.length} Mitglied{org.members.length !== 1 ? "er" : ""}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteOrganization(org.id)}
                        disabled={actionBusy === `delete-${org.id}`}
                        className="rounded-lg border border-red-300/30 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-100 hover:bg-red-500/25 disabled:opacity-50"
                      >
                        {actionBusy === `delete-${org.id}` ? "Löscht …" : "Löschen"}
                      </button>
                    </div>

                    <div className="mt-4">
                      <h4 className="text-sm font-medium text-white/70">Mitglieder</h4>
                      <ul className="mt-3 space-y-2">
                        {org.members.map((member) => (
                          <li key={member.user_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm">
                            <div className="flex items-center gap-3">
                              <span className="font-medium">{member.display_name ?? member.user_id.slice(0, 8)}</span>
                              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${ROLE_COLORS[member.role]}`}>
                                {ROLE_LABELS[member.role]}
                              </span>
                              {member.role !== "owner" && (
                                <span className="text-xs text-white/40">seit {formatDateTime(member.created_at)}</span>
                              )}
                            </div>
                            {member.role !== "owner" ? (
                              <div className="flex items-center gap-2">
                                <select
                                  value={member.role}
                                  onChange={(e) => updateMemberRole(org.id, member.user_id, e.target.value as "admin" | "member")}
                                  disabled={actionBusy === `role-${member.user_id}`}
                                  className="rounded-lg border border-violet-300/20 bg-[#150F35] px-2 py-1.5 text-xs text-white outline-none focus:border-violet-400"
                                >
                                  <option value="admin">Admin</option>
                                  <option value="member">Mitglied</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() => removeMember(org.id, member.user_id)}
                                  disabled={actionBusy === `remove-${member.user_id}`}
                                  className="rounded-lg border border-red-300/30 bg-red-500/15 px-2 py-1.5 text-xs font-medium text-red-100 hover:bg-red-500/25 disabled:opacity-50"
                                >
                                  Entfernen
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-white/40">Eigentümer</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-4 pt-4 border-t border-violet-300/10">
                      <h4 className="text-sm font-medium text-white/70">Mitglied einladen</h4>
                      <div className="mt-3 flex flex-wrap items-end gap-3">
                        <label className="flex-1 min-w-[200px] text-xs text-white/60">
                          E-Mail
                          <input
                            type="email"
                            value={inviteEmail}
                            onChange={(e) => setInviteEmail(e.target.value)}
                            placeholder="kollege@example.com"
                            className="mt-1 w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                          />
                        </label>
                        <label className="text-xs text-white/60">
                          Rolle
                          <select
                            value={inviteRole}
                            onChange={(e) => setInviteRole(e.target.value as "admin" | "member")}
                            className="mt-1 w-full rounded-lg border border-violet-300/20 bg-[#150F35] px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                          >
                            <option value="member">Mitglied</option>
                            <option value="admin">Admin</option>
                          </select>
                        </label>
                        <button
                          type="button"
                          onClick={() => inviteMember(org.id)}
                          disabled={actionBusy === `invite-${org.id}` || !inviteEmail.trim()}
                          className="rounded-lg border border-violet-300/30 bg-violet-500/20 px-3 py-2 text-sm font-medium text-violet-100 transition hover:bg-violet-500/30 disabled:opacity-50"
                        >
                          {actionBusy === `invite-${org.id}` ? "Lädt …" : "Einladen"}
                        </button>
                      </div>
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </section>
    </main>
  );
}