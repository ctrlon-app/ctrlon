"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const NAV_ITEMS = [
  { href: "/app", label: "Chat" },
  { href: "/app/command-center", label: "Kommandozentrale" },
  { href: "/app/learning", label: "Lernen" },
  { href: "/app/missions", label: "Missionen" },
  { href: "/app/agents", label: "Agenten" },
  { href: "/app/knowledge", label: "Wissen" },
  { href: "/app/templates", label: "Vorlagen" },
  { href: "/app/costs", label: "Kosten" },
  { href: "/app/search", label: "Suche" },
  { href: "/app/status", label: "Status" },
  { href: "/app/organizations", label: "Organisationen" },
  { href: "/app/settings", label: "Einstellungen" },
];

export default function AppHeader() {
  const router = useRouter();
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let active = true;
    fetch("/api/notifications", { headers: { Accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (active && payload && typeof payload.unread_count === "number") {
          setUnread(payload.unread_count);
        }
      })
      .catch(() => {
        // Benachrichtigungen sind optional; Fehler nicht sichtbar machen.
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  async function handleLogout() {
    setSigningOut(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="relative z-10 flex w-full flex-wrap items-center justify-between gap-4 py-6 sm:py-8">
      <Link href="/" aria-label="CTRLON Startseite">
        <Image
          src="/ai-logo.png"
          alt="CTRLON"
          width={120}
          height={113}
          priority
          className="h-[4.5rem] w-auto drop-shadow-[0_0_24px_rgba(139,92,246,0.6)] transition hover:brightness-110 sm:h-24"
        />
      </Link>

      <nav className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        {NAV_ITEMS.map((item) => {
          const isActive =
            item.href === "/app"
              ? pathname === "/app"
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={
                isActive
                  ? "font-semibold text-white"
                  : "text-violet-300 transition hover:text-violet-200"
              }
            >
              {item.label}
            </Link>
          );
        })}
        <Link
          href="/app/notifications"
          className={
            pathname === "/app/notifications" || pathname.startsWith("/app/notifications/")
              ? "inline-flex items-center gap-1.5 font-semibold text-white"
              : "inline-flex items-center gap-1.5 text-violet-300 transition hover:text-violet-200"
          }
        >
          Mitteilungen
          {unread > 0 ? (
            <span className="rounded-full bg-fuchsia-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </Link>
        <Link
          href="/"
          className="text-violet-300 transition hover:text-violet-200"
        >
          Zur Startseite
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          disabled={signingOut}
          className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1.5 text-violet-200 transition hover:bg-white/10 disabled:opacity-50"
        >
          {signingOut ? "Abmelden…" : "Abmelden"}
        </button>
      </nav>
    </header>
  );
}
