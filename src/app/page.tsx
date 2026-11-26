import WaitlistForm from "@/components/WaitlistForm";

const features = [
  {
    title: "KI-Modelle",
    text: "CTRLON wählt für jede Aufgabe das passende Modell, statt dich an einen Anbieter zu binden.",
  },
  {
    title: "Agenten",
    text: "Agenten erledigen mehrstufige Aufgaben und fragen bei kritischen Schritten bei dir nach.",
  },
  {
    title: "Wissen",
    text: "Deine Dokumente und Daten bleiben unter deiner Kontrolle und werden gezielt genutzt.",
  },
  {
    title: "Workflows",
    text: "Wiederkehrende Abläufe automatisierst du einmal und behältst jederzeit den Überblick.",
  },
];

const steps = [
  "Du nennst CTRLON ein Ziel.",
  "CTRLON plant die Schritte und wählt passende Modelle und Tools.",
  "Bei kritischen Schritten fragt CTRLON bei dir nach.",
  "Du erhältst ein nachvollziehbares Ergebnis samt Protokoll.",
];

export default function Home() {
  return (
    <main className="min-h-screen bg-[#070a12] text-white">
      <section className="mx-auto max-w-3xl px-6 pt-24 pb-16 text-center">
        <p className="mb-4 text-sm font-semibold uppercase tracking-widest text-cyan-300">
          CTRLON
        </p>
        <h1 className="text-4xl font-bold leading-tight sm:text-5xl">
          Übernimm die Kontrolle über deine KI.
        </h1>
        <p className="mt-6 text-lg text-white/70">
          CTRLON bündelt Modelle, Agenten, Wissen und Workflows an einem Ort,
          transparent, nachvollziehbar und unter deiner Kontrolle.
        </p>
        <a
          href="#warteliste"
          className="mt-8 inline-block rounded-lg bg-cyan-400 px-6 py-3 font-semibold text-black"
        >
          Early Access sichern
        </a>
      </section>

      <section className="mx-auto grid max-w-4xl gap-4 px-6 pb-16 sm:grid-cols-2">
        {features.map((f) => (
          <div
            key={f.title}
            className="rounded-xl border border-white/10 bg-white/5 p-6"
          >
            <h2 className="text-lg font-semibold">{f.title}</h2>
            <p className="mt-2 text-white/70">{f.text}</p>
          </div>
        ))}
      </section>

      <section className="mx-auto max-w-2xl px-6 pb-20">
        <h2 className="mb-6 text-2xl font-bold">So funktioniert es</h2>
        <ol className="list-decimal space-y-3 pl-6 text-white/80">
          {steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </section>

      <section id="warteliste" className="mx-auto max-w-xl px-6 pb-24">
        <WaitlistForm />
      </section>

      <footer className="border-t border-white/10 py-8 text-center text-sm text-white/50">
        © 2026 CTRLON ·{" "}
        <a href="/impressum" className="underline">Impressum</a> ·{" "}
        <a href="/datenschutz" className="underline">Datenschutz</a>
      </footer>
    </main>
  );
}
