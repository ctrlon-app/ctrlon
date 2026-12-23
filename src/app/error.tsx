"use client";

import Link from "next/link";
import PublicPageShell from "@/components/PublicPageShell";

const gradientText =
  "bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <PublicPageShell>
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
        Fehler
      </p>
      <h1 className="text-3xl font-bold leading-tight sm:text-4xl">
        Etwas ist <span className={gradientText}>schiefgelaufen.</span>
      </h1>
      <p className="mt-4 leading-relaxed text-violet-100/70">
        Die Seite konnte nicht geladen werden. Bitte versuche es erneut.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-7 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110"
        >
          Erneut versuchen
        </button>
        <Link
          href="/"
          className="rounded-xl border border-violet-300/25 bg-white/5 px-7 py-3 font-semibold text-violet-100 transition hover:bg-white/10"
        >
          Zur Startseite
        </Link>
      </div>
    </PublicPageShell>
  );
}
