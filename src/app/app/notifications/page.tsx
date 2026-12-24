"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";

interface NotificationRow {
  id: string;
  mission_id: string | null;
  approval_id: string | null;
  kind: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

const KIND_LABELS: Record<string, string> = {
  approval_required: "Freigabe erforderlich",
  mission_completed: "Mission abgeschlossen",
  mission_failed: "Mission fehlgeschlagen",
  mission_awaiting_approval: "Mission wartet auf Freigabe",
  system: "System",
};

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("de-DE", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function NotificationsPage() {
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/notifications", {
        headers: { Accept: "application/json" },
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Benachrichtigungen konnten nicht geladen werden."
        );
      }
      setItems(payload.notifications ?? []);
      setUnread(payload.unread_count ?? 0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Benachrichtigungen konnten nicht geladen werden."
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

  async function markRead(id?: string) {
    setBusy(id ?? "all");
    setError(null);
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { id } : {}),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Benachrichtigungen konnten nicht aktualisiert werden."
        );
      }
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Benachrichtigungen konnten nicht aktualisiert werden."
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

      <section className="relative z-10 mx-auto w-full max-w-3xl">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
              Hinweise
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Deine{" "}
              <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
                Mitteilungen
              </span>
            </h1>
            <p className="mt-2 text-sm text-white/60">
              Freigaben und abgeschlossene oder fehlgeschlagene Missionen.
            </p>
          </div>
          {unread > 0 ? (
            <button
              type="button"
              onClick={() => markRead()}
              disabled={busy !== null}
              className="rounded-xl border border-violet-300/20 bg-white/5 px-4 py-2 text-sm text-violet-200 transition hover:bg-white/10 disabled:opacity-40"
            >
              {busy === "all" ? "Wird markiert…" : `Alle als gelesen markieren (${unread})`}
            </button>
          ) : null}
        </div>

        {error ? (
          <div role="alert" className="mb-6 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </div>
        ) : null}

        {loading ? (
          <p className="text-sm text-white/50">Mitteilungen werden geladen …</p>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-8 text-center text-sm text-white/50">
            Noch keine Mitteilungen vorhanden.
          </div>
        ) : (
          <ul className="space-y-3">
            {items.map((item) => (
              <li
                key={item.id}
                className={`rounded-2xl border p-4 ${
                  item.read_at
                    ? "border-violet-300/15 bg-[#0F0A26]/70"
                    : "border-fuchsia-300/30 bg-fuchsia-500/10"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-violet-300/70">
                      {KIND_LABELS[item.kind] ?? item.kind}
                    </p>
                    <p className="mt-1 font-medium text-white">{item.title}</p>
                  </div>
                  <time className="text-xs text-white/40">{formatDateTime(item.created_at)}</time>
                </div>
                {item.body ? <p className="mt-2 text-sm text-white/70">{item.body}</p> : null}
                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                  {item.mission_id ? (
                    <Link href="/app/missions" className="text-violet-300 underline hover:text-violet-200">
                      Mission öffnen
                    </Link>
                  ) : null}
                  {!item.read_at ? (
                    <button
                      type="button"
                      onClick={() => markRead(item.id)}
                      disabled={busy !== null}
                      className="text-white/60 underline hover:text-white disabled:opacity-40"
                    >
                      {busy === item.id ? "…" : "Als gelesen markieren"}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
