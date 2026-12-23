import type { Metadata } from "next";
import Link from "next/link";
import PublicPageShell from "@/components/PublicPageShell";

export const metadata: Metadata = {
  title: "Konzept – CTRLON",
  description:
    "CTRLON ist die Kommandozentrale für alle KI: modelle, Agenten, Wissen und Workflows an einem Ort – transparent, nachvollziehbar und unter deiner Kontrolle.",
  alternates: { canonical: "/konzept" },
};

const gradientText =
  "bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent";

const istPunkte = [
  "Modelle, Agenten, Wissen, Workflows und Tools an einem Ort.",
  "Kein einzelner Agent, sondern Orchestrierung mehrerer Rollen.",
  "Einfach für Privatpersonen, Selbstständige und kleine Teams.",
  "Kontrolle durch Regeln, Freigaben und Nachvollziehbarkeit.",
  "Persönliches Wissen gehört dem Nutzer.",
];

const modellunabhaengig = [
  "Jede Aufgabe, jeder Flow und jeder Skill ist mit allen KI-Modellen kompatibel.",
  "Der Nutzer hat seine KI unter Kontrolle.",
  "Der Nutzer weiß, welche KI er für welches Ziel am besten nutzt.",
  "Alternativen stehen immer bereit.",
  "Ist die beste KI nicht verbunden, empfiehlt CTRLON sie und erklärt die Anbindung.",
];

const kontrolle = [
  "Regeln gelten bei jeder KI-Aktion.",
  "Kritische Schritte laufen nur mit Freigabe.",
  "Jede Aktion ist nachvollziehbar und protokolliert.",
  "Quellen, Entscheidungen und Freigaben bleiben sichtbar.",
];

const nicht = [
  "Kein Chatbot.",
  "Kein einzelner Agent.",
  "Kein Workflow-Builder für Entwickler.",
  "Kein Anbieter-gebundenes KI-Ökosystem.",
  "Kein Auto-Pilot ohne Kontrolle.",
];

function Card({
  title,
  items,
}: {
  title: string;
  items: string[];
}) {
  return (
    <div className="group relative">
      <div className="absolute -inset-px rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 opacity-30 blur-md transition duration-500 group-hover:opacity-80" />
      <div className="relative h-full rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-7">
        <h2 className="text-xl font-semibold text-white">{title}</h2>
        <ul className="mt-4 space-y-2.5 text-violet-100/75">
          {items.map((item) => (
            <li key={item} className="flex gap-3">
              <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gradient-to-r from-violet-400 to-fuchsia-400" />
              <span className="leading-relaxed">{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function KonzeptPage() {
  return (
    <PublicPageShell>
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
        Konzept
      </p>
      <h1 className="text-3xl font-bold leading-tight sm:text-4xl">
        Die Kommandozentrale für <span className={gradientText}>alle KI.</span>
      </h1>
      <p className="mt-4 text-lg leading-relaxed text-violet-100/70">
        CTRLON bündelt Modelle, Agenten, Wissen und Workflows an einem Ort –
        transparent, nachvollziehbar und unter deiner Kontrolle.
      </p>

      <div className="mt-10 grid gap-6 sm:grid-cols-2">
        <Card title="Was CTRLON ist" items={istPunkte} />
        <Card title="Was CTRLON nicht ist" items={nicht} />
        <Card title="Modellunabhängig" items={modellunabhaengig} />
        <Card title="Kontrolle" items={kontrolle} />
      </div>

      <div className="mt-12 flex flex-wrap gap-3">
        <Link
          href="/funktionen"
          className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-7 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110"
        >
          Funktionen ansehen
        </Link>
        <Link
          href="/beispiel"
          className="rounded-xl border border-violet-300/25 bg-white/5 px-7 py-3 font-semibold text-violet-100 transition hover:bg-white/10"
        >
          Beispiel ansehen
        </Link>
      </div>
    </PublicPageShell>
  );
}
