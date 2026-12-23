import type { Metadata } from "next";
import Link from "next/link";
import PublicPageShell from "@/components/PublicPageShell";

export const metadata: Metadata = {
  title: "Funktionen – CTRLON",
  description:
    "Was CTRLON kann: Ziel eingeben, Plan erstellen, Modelle, Agenten und Tools auswählen, Regeln anwenden, Freigaben bei kritischen Schritten, Wissen speichern und Ergebnisse nachvollziehen.",
  alternates: { canonical: "/funktionen" },
};

const gradientText =
  "bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent";

const kernfunktionen = [
  "Ziel eingeben.",
  "Plan erstellen.",
  "Modelle, Agenten und Tools auswählen.",
  "Regeln anwenden.",
  "Freigaben bei kritischen Schritten.",
  "Wissen speichern und wiederverwenden.",
  "Ergebnisse und Protokolle nachvollziehen.",
];

const bereiche = [
  {
    title: "Kommandozentrale",
    text: "Dein Überblick: Missionen, offene Freigaben, zuletzt verwendete Modelle und die Aktivität deines Kontos.",
  },
  {
    title: "Missionen",
    text: "Beschreibe dein Ziel, prüfe den vorgeschlagenen Plan, bestätige ihn und gib kritische Schritte einzeln frei.",
  },
  {
    title: "Agenten",
    text: "Eingebaute Rollen für Planung, Recherche, Analyse, Text und Automatisierung – ergänzt um eigene Agenten mit eigenem System-Prompt.",
  },
  {
    title: "Wissen & Mission Memory",
    text: "Speichere Dokumente, Notizen und Quellen. Abgeschlossene Missionen werden ausgewertet und als wiederverwendbares Wissen aufbereitet.",
  },
  {
    title: "Einstellungen",
    text: "Profil, Regeln für Freigaben und Kosten sowie Provider-Anbindungen an einem Ort. Kostenpflichtige Modelle bleiben ohne ausdrückliche Freigabe gesperrt.",
  },
  {
    title: "Nachvollziehbarkeit",
    text: "Jede Mission führt ein Protokoll aus Ereignissen, Schritt-Ergebnissen und Freigaben – vom Start bis zum gespeicherten Ergebnis.",
  },
];

export default function FunktionenPage() {
  return (
    <PublicPageShell>
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
        Funktionen
      </p>
      <h1 className="text-3xl font-bold leading-tight sm:text-4xl">
        Was CTRLON <span className={gradientText}>kann.</span>
      </h1>
      <p className="mt-4 text-lg leading-relaxed text-violet-100/70">
        Vier Kräfte. Ein Ort. Modelle, Agenten, Wissen und Workflows greifen in
        jeder Mission zusammen.
      </p>

      <section className="mt-10">
        <h2 className="text-xl font-semibold text-white">Kernfunktionen</h2>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2">
          {kernfunktionen.map((item, index) => (
            <li
              key={item}
              className="flex items-start gap-4 rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-4"
            >
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-violet-300/20 bg-gradient-to-br from-violet-500/30 to-fuchsia-500/20 shadow-[0_0_30px_rgba(139,92,246,0.35)]">
                <span className={`text-sm font-bold ${gradientText}`}>
                  {String(index + 1).padStart(2, "0")}
                </span>
              </span>
              <span className="pt-1.5 leading-relaxed text-violet-100/80">
                {item}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-12">
        <h2 className="text-xl font-semibold text-white">In der Plattform</h2>
        <div className="mt-4 grid gap-6 sm:grid-cols-2">
          {bereiche.map((bereich) => (
            <div key={bereich.title} className="relative">
              <div className="absolute -inset-px rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 opacity-30 blur-md" />
              <div className="relative h-full rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                <h3 className="font-semibold text-white">{bereich.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-violet-100/70">
                  {bereich.text}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="mt-12 flex flex-wrap gap-3">
        <Link
          href="/#warteliste"
          className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-7 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110"
        >
          Early Access sichern
        </Link>
        <Link
          href="/login"
          className="rounded-xl border border-violet-300/25 bg-white/5 px-7 py-3 font-semibold text-violet-100 transition hover:bg-white/10"
        >
          Anmelden
        </Link>
      </div>
    </PublicPageShell>
  );
}
