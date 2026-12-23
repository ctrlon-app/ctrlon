import type { Metadata } from "next";
import Link from "next/link";
import PublicPageShell from "@/components/PublicPageShell";

export const metadata: Metadata = {
  title: "Beispiel – CTRLON",
  description:
    "So läuft eine Mission in CTRLON ab: Ziel formulieren, Plan prüfen, Freigaben erteilen, Ergebnis und Protokoll erhalten.",
  alternates: { canonical: "/beispiel" },
};

const gradientText =
  "bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent";

const schritte = [
  {
    title: "Ziel formulieren",
    text: "Du beschreibst, was erreicht werden soll – in eigenen Worten, ohne technisches Setup.",
  },
  {
    title: "Plan erhalten",
    text: "CTRLON zerlegt das Ziel in Schritte und ordnet passende Modelle, Agenten und Tools zu.",
  },
  {
    title: "Regeln & Freigaben",
    text: "Deine Regeln gelten bei jedem Schritt. Kritische Aktionen wie Daten ändern, E-Mails senden oder kostenpflichtige Dienste laufen nur nach deiner Freigabe.",
  },
  {
    title: "Ergebnis & Protokoll",
    text: "Du erhältst das Ergebnis samt nachvollziehbarem Protokoll aus Ereignissen und Freigaben. Die Mission wird ausgewertet und als Wissen gespeichert.",
  },
];

export default function BeispielPage() {
  return (
    <PublicPageShell>
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
        Beispiel
      </p>
      <h1 className="text-3xl font-bold leading-tight sm:text-4xl">
        So sieht eine <span className={gradientText}>Mission</span> aus.
      </h1>
      <p className="mt-4 text-lg leading-relaxed text-violet-100/70">
        Ein beispielhafter Ablauf, wie CTRLON ein Ziel in überprüfbare Schritte
        überführt – transparent und unter deiner Kontrolle.
      </p>

      <section className="relative mt-10">
        <div className="absolute -inset-px rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 opacity-30 blur-md" />
        <div className="relative rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-7">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
            Beispielziel
          </p>
          <p className="mt-3 text-lg text-white">
            „Werte meine gespeicherten Notizen zum Quartal aus und erstelle
            einen ersten Berichtsentwurf.“
          </p>
          <ul className="mt-5 space-y-2 text-sm text-violet-100/70">
            <li>
              <span className="font-semibold text-violet-200">Aktion:</span>{" "}
              Analyse deiner Wissensquelle (Dokument lesen)
            </li>
            <li>
              <span className="font-semibold text-violet-200">Aktion:</span>{" "}
              Ergebnis erzeugen (Berichtsentwurf)
            </li>
            <li>
              <span className="font-semibold text-violet-200">Regel:</span>{" "}
              Keine Veröffentlichung, keine E-Mail ohne Freigabe
            </li>
          </ul>
        </div>
      </section>

      <ol className="mt-10 space-y-4">
        {schritte.map((schritt, index) => (
          <li
            key={schritt.title}
            className="flex items-start gap-4 rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6"
          >
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-300/20 bg-gradient-to-br from-violet-500/30 to-fuchsia-500/20 shadow-[0_0_30px_rgba(139,92,246,0.35)]">
              <span className={`text-base font-bold ${gradientText}`}>
                {String(index + 1).padStart(2, "0")}
              </span>
            </span>
            <div>
              <h2 className="font-semibold text-white">{schritt.title}</h2>
              <p className="mt-1 leading-relaxed text-violet-100/70">
                {schritt.text}
              </p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-12 flex flex-wrap gap-3">
        <Link
          href="/#warteliste"
          className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-7 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110"
        >
          Early Access sichern
        </Link>
        <Link
          href="/konzept"
          className="rounded-xl border border-violet-300/25 bg-white/5 px-7 py-3 font-semibold text-violet-100 transition hover:bg-white/10"
        >
          Konzept ansehen
        </Link>
      </div>
    </PublicPageShell>
  );
}
