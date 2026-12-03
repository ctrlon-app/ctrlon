import Image from "next/image";
import WaitlistForm from "@/components/WaitlistForm";

const icon = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className: "h-7 w-7",
};

const features = [
  {
    title: "KI-Modelle",
    text: "CTRLON wählt für jede Aufgabe das passende Modell, statt dich an einen Anbieter zu binden.",
    svg: (
      <svg viewBox="0 0 24 24" {...icon}>
        <rect x="6" y="6" width="12" height="12" rx="2" />
        <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
        <circle cx="12" cy="12" r="1.5" />
      </svg>
    ),
  },
  {
    title: "Agenten",
    text: "Agenten erledigen mehrstufige Aufgaben und fragen bei kritischen Schritten bei dir nach.",
    svg: (
      <svg viewBox="0 0 24 24" {...icon}>
        <path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4L12 3z" />
        <path d="M18.5 15l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1z" />
      </svg>
    ),
  },
  {
    title: "Wissen",
    text: "Deine Dokumente und Daten bleiben unter deiner Kontrolle und werden gezielt genutzt.",
    svg: (
      <svg viewBox="0 0 24 24" {...icon}>
        <ellipse cx="12" cy="6" rx="7" ry="3" />
        <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
        <path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
      </svg>
    ),
  },
  {
    title: "Workflows",
    text: "Wiederkehrende Abläufe automatisierst du einmal und behältst jederzeit den Überblick.",
    svg: (
      <svg viewBox="0 0 24 24" {...icon}>
        <circle cx="5" cy="6" r="2" />
        <circle cx="19" cy="12" r="2" />
        <circle cx="5" cy="18" r="2" />
        <path d="M7 6h4a3 3 0 013 3v0a3 3 0 003 3M7 18h4a3 3 0 003-3v0" />
      </svg>
    ),
  },
];

const steps = [
  "Du nennst CTRLON ein Ziel.",
  "CTRLON plant die Schritte und wählt passende Modelle und Tools.",
  "Bei kritischen Schritten fragt CTRLON bei dir nach.",
  "Du erhältst ein nachvollziehbares Ergebnis samt Protokoll.",
];

const gradientText =
  "bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent";

export default function Home() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-[#0B0820] text-white">
      <div className="pointer-events-none absolute left-1/2 top-0 h-[650px] w-[1000px] -translate-x-1/2 rounded-full bg-violet-600/40 blur-[140px]" />
      <div className="pointer-events-none absolute right-[-200px] top-[900px] h-[700px] w-[700px] rounded-full bg-fuchsia-600/35 blur-[140px]" />
      <div className="pointer-events-none absolute left-[-200px] top-[1500px] h-[700px] w-[700px] rounded-full bg-indigo-600/40 blur-[140px]" />

      <nav className="relative z-10 mx-auto flex max-w-5xl justify-end px-6 pt-6">
        <a
          href="/anmelden"
          className="rounded-xl border border-violet-300/25 px-5 py-2 text-sm font-semibold text-violet-100 transition hover:border-violet-300/60 hover:bg-violet-500/10"
        >
          Anmelden
        </a>
      </nav>
      <section className="relative mx-auto max-w-3xl px-6 pt-12 pb-20 text-center">
        <Image
          src="/logo.png"
          alt="CTRLON – Control Your AI."
          width={1125}
          height={978}
          priority
          className="mx-auto w-72 drop-shadow-[0_0_60px_rgba(139,92,246,0.55)] sm:w-96"
        />
        <h1 className="mt-6 text-4xl font-bold leading-tight sm:text-5xl">
          Übernimm die Kontrolle über <span className={gradientText}>deine KI.</span>
        </h1>
        <p className="mt-6 text-lg text-violet-100/70">
          CTRLON bündelt Modelle, Agenten, Wissen und Workflows an einem Ort,
          transparent, nachvollziehbar und unter deiner Kontrolle.
        </p>
        <a
          href="#warteliste"
          className="mt-8 inline-block rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-7 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110"
        >
          Early Access sichern
        </a>
      </section>

      <section className="relative mx-auto max-w-5xl px-6 pb-24">
        <p className="mb-3 text-center text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
          Was CTRLON kann
        </p>
        <h2 className="mb-12 text-center text-3xl font-bold sm:text-4xl">
          Vier Kräfte. <span className={gradientText}>Ein Ort.</span>
        </h2>
        <div className="grid gap-6 sm:grid-cols-2">
          {features.map((f) => (
            <div key={f.title} className="group relative">
              <div className="absolute -inset-px rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 opacity-30 blur-md transition duration-500 group-hover:opacity-80" />
              <div className="relative h-full rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-7 transition duration-500 group-hover:-translate-y-1">
                <div className="mb-5 inline-flex h-14 w-14 items-center justify-center rounded-xl border border-violet-300/20 bg-gradient-to-br from-violet-500/30 to-fuchsia-500/20 text-violet-200 shadow-[0_0_30px_rgba(139,92,246,0.35)]">
                  {f.svg}
                </div>
                <h3 className="text-xl font-semibold text-white">{f.title}</h3>
                <p className="mt-3 leading-relaxed text-violet-100/70">{f.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="relative mx-auto max-w-5xl px-6 pb-24">
        <p className="mb-3 text-center text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
          Ablauf
        </p>
        <h2 className="mb-12 text-center text-3xl font-bold sm:text-4xl">
          So funktioniert <span className={gradientText}>es</span>
        </h2>
        <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s} className="group relative">
              <div className="absolute -inset-px rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 opacity-30 blur-md transition duration-500 group-hover:opacity-80" />
              <div className="relative h-full rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6 transition duration-500 group-hover:-translate-y-1">
                <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-violet-300/20 bg-gradient-to-br from-violet-500/30 to-fuchsia-500/20 shadow-[0_0_30px_rgba(139,92,246,0.35)]">
                  <span className={`text-xl font-bold ${gradientText}`}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                </div>
                <p className="leading-relaxed text-violet-100/80">{s}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="warteliste" className="relative mx-auto max-w-xl px-6 pb-24">
        <h2 className="mb-8 text-center text-3xl font-bold">
          Sichere dir deinen <span className={gradientText}>Platz.</span>
        </h2>
        <WaitlistForm />
      </section>

      <footer className="relative border-t border-violet-400/20 py-8 text-center text-sm text-violet-100/50">
        © 2026 CTRLON-LABS ·{" "}
        <a href="/impressum" className="underline">Impressum</a> ·{" "}
        <a href="/datenschutz" className="underline">Datenschutz</a>
      </footer>
    </main>
  );
}
