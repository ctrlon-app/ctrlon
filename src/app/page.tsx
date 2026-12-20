import Image from "next/image";
import Link from "next/link";
import WaitlistForm from "@/components/WaitlistForm";

const nav = [
  ["Produkt", "#produkt"],
  ["So funktioniert's", "#ablauf"],
  ["Kontrolle", "#kontrolle"],
  ["Einsatzbereiche", "#welten"],
  ["Geschäftsmodell", "#modell"],
];

const capabilities = [
  {
    number: "01",
    title: "Verstehen",
    text: "CTRLON erfasst Ziel, Kontext und gewünschtes Ergebnis. Unklare Anforderungen werden sichtbar, bevor Arbeit beginnt.",
    tag: "Mission Intelligence",
  },
  {
    number: "02",
    title: "Planen",
    text: "Aus einem Auftrag entsteht ein überprüfbarer Plan mit Arbeitsschritten, Erfolgskriterien und klaren Abhängigkeiten.",
    tag: "Strategie statt Prompt-Chaos",
  },
  {
    number: "03",
    title: "Orchestrieren",
    text: "Modelle und verfügbare Fähigkeiten werden passend zur Aufgabe ausgewählt. Anbieter bleiben austauschbare Ressourcen.",
    tag: "Model- & Capability-Auswahl",
  },
  {
    number: "04",
    title: "Ausführen",
    text: "Die Mission arbeitet Schritt für Schritt. Ergebnisse und Zwischenstände werden gespeichert. Die zuverlässige Wiederaufnahme im Hintergrund befindet sich im Ausbau.",
    tag: "Adaptive Execution",
  },
  {
    number: "05",
    title: "Prüfen",
    text: "Quellen, Anforderungen und Ergebnisse werden anhand definierter Kriterien kontrolliert. Unsicherheiten bleiben erkennbar.",
    tag: "Verification Engine",
  },
  {
    number: "06",
    title: "Lernen",
    text: "Bewährte Abläufe und Nutzerpräferenzen werden strukturiert gespeichert und für spätere Aufgaben nutzbar gemacht.",
    tag: "Mission Memory",
  },
];

const domains = [
  { title: "Personal", subtitle: "Dein Alltag", text: "Informationen ordnen, Entscheidungen vorbereiten und wiederkehrende persönliche Aufgaben koordinieren.", symbol: "P" },
  { title: "Business", subtitle: "Dein Unternehmen", text: "Recherche, Kundenarbeit, interne Abläufe und wiederkehrende Geschäftsprozesse zusammenführen.", symbol: "B" },
  { title: "Professional", subtitle: "Deine Expertise", text: "Wissensarbeit strukturieren, Dokumente bearbeiten und spezialisierte Arbeitsabläufe kontrolliert ausführen.", symbol: "Pr" },
  { title: "Research", subtitle: "Deine Erkenntnisse", text: "Quellen recherchieren, Informationen vergleichen, Ergebnisse prüfen und Berichte erstellen.", symbol: "R" },
];

const principles = [
  ["Du bestimmst die Regeln", "Kostenmodus, Datenfreigaben, Modellpräferenzen und Genehmigungen werden vom Nutzer festgelegt."],
  ["Keine versteckten Kosten", "Kostenpflichtige Modellnutzung erfolgt nur in einem ausdrücklich aktivierten und freigegebenen Modus."],
  ["Nachvollziehbare Arbeit", "Missionen erhalten Status, Zwischenergebnisse, Quellen und ein nachvollziehbares Ereignisprotokoll."],
  ["Dein Kontext bleibt deiner", "Nutzer- und Unternehmensdaten werden getrennt verwaltet. Zugangsdaten gehören ausschließlich in geschützte serverseitige Speicher."],
];

const faqs = [
  ["Ist CTRLON ein weiterer KI-Chatbot?", "Nein. CTRLON ist die Steuerungs- und Ausführungsebene über verschiedenen Modellen und Werkzeugen. Du formulierst ein Ziel; CTRLON organisiert den Arbeitsprozess."],
  ["Muss ich mich auf einen KI-Anbieter festlegen?", "Nein. Die Architektur ist modellunabhängig. Der aktuelle Entwicklungsstand nutzt OpenRouter als zentralen Modellzugang. Weitere direkte Provider-Anbindungen werden schrittweise ergänzt."],
  ["Kann CTRLON kostenlos genutzt werden?", "Der Einstieg ist auf kostenlose Modelle und klar ausgewiesene Kontingente ausgelegt. BYOK ist als Zugangsmodell vorgesehen. Kostenpflichtige Managed-Model-Nutzung benötigt eine ausdrückliche Aktivierung und Freigabe."],
  ["Führt CTRLON Aktionen in anderen Diensten aus?", "Die Plattform bereitet diese Fähigkeit mit einer Capability Registry und Sicherheitsregeln vor. Eine registrierte Integration ist noch keine aktive Verbindung. Externe Aktionen werden erst nach implementierter Anbindung, Berechtigungsprüfung und Freigabe ausgeführt."],
  ["Für wen ist CTRLON gedacht?", "Für Menschen, Selbstständige und kleine Teams, die mehrere KI-Modelle und digitale Werkzeuge einsetzen und ihre Arbeit an einem Ort steuern möchten."],
];

function Arrow({ light = false }: { light?: boolean }) {
  return <span aria-hidden="true" className={light ? "ml-2 inline-block text-violet-200" : "ml-2 inline-block"}>↗</span>;
}

function SectionTitle({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <div className="mx-auto mb-12 max-w-3xl text-center">
      <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-violet-300/75">{eyebrow}</p>
      <h2 className="mt-4 text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">{title}</h2>
      <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-violet-100/60">{text}</p>
    </div>
  );
}

function Mark({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex h-9 min-w-9 items-center justify-center rounded-xl border border-violet-300/20 bg-violet-400/10 px-2 text-sm font-semibold text-violet-200">{children}</span>;
}

export default function Home() {
  return (
    <main className="relative min-h-screen overflow-x-clip bg-[#080612] text-white">
      <div className="pointer-events-none absolute left-1/2 top-[-18rem] h-[42rem] w-[68rem] -translate-x-1/2 rounded-full bg-violet-700/25 blur-[150px]" />
      <div className="pointer-events-none absolute -right-72 top-[70rem] h-[42rem] w-[42rem] rounded-full bg-fuchsia-700/10 blur-[150px]" />
      <div className="pointer-events-none absolute -left-72 top-[120rem] h-[38rem] w-[38rem] rounded-full bg-indigo-700/10 blur-[150px]" />

      <header className="sticky top-0 z-50 border-b border-white/[0.07] bg-[#080612]/85 backdrop-blur-2xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-3.5 sm:px-8">
          <Link href="/" aria-label="CTRLON Startseite" className="flex items-center gap-3">
            <Image src="/logo.png" alt="CTRLON" width={54} height={48} priority className="h-10 w-auto" />
            <span className="hidden text-[10px] font-semibold tracking-[0.25em] text-violet-100/55 sm:block">YOUR WORLD. ONE INTELLIGENCE.</span>
          </Link>
          <nav aria-label="Hauptnavigation" className="hidden items-center gap-7 lg:flex">
            {nav.map(([label, href]) => <a key={href} href={href} className="text-sm text-violet-100/65 transition hover:text-white">{label}</a>)}
          </nav>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link href="/anmelden" className="hidden rounded-xl px-4 py-2 text-sm text-violet-100/75 transition hover:bg-white/5 sm:inline-flex">Anmelden</Link>
            <a href="#early-access" className="rounded-xl border border-violet-300/30 bg-violet-500/15 px-4 py-2.5 text-sm font-semibold text-white shadow-[0_0_24px_rgba(139,92,246,.16)] transition hover:border-violet-200/60 hover:bg-violet-500/25">Early Access <Arrow /></a>
          </div>
        </div>
      </header>

      <section className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 pb-24 pt-20 sm:px-8 sm:pt-28 lg:grid-cols-[1.02fr_.98fr] lg:gap-16 lg:pb-32">
        <div className="relative z-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-300/20 bg-violet-300/[0.07] px-3.5 py-2 text-[11px] font-medium tracking-wide text-violet-100/80">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_12px_rgba(110,231,183,.8)]" />
            DIE KOMMANDOZENTRALE FÜR DEINE KI
          </div>
          <h1 className="mt-7 max-w-3xl text-5xl font-semibold leading-[1.04] tracking-[-0.055em] sm:text-6xl xl:text-7xl">
            Du gibst das Ziel vor.
            <span className="mt-2 block bg-gradient-to-r from-violet-300 via-fuchsia-300 to-indigo-300 bg-clip-text text-transparent">CTRLON organisiert den Weg.</span>
          </h1>
          <p className="mt-7 max-w-xl text-lg leading-8 text-violet-100/65">
            Eine zentrale Intelligenz für deine KI-Modelle, Agenten und digitalen Werkzeuge. CTRLON plant Aufgaben, koordiniert verfügbare Fähigkeiten und macht Ergebnisse nachvollziehbar.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <a href="#early-access" className="inline-flex min-h-13 items-center justify-center rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-7 py-3.5 text-sm font-semibold text-white shadow-[0_12px_42px_rgba(139,92,246,.28)] transition hover:brightness-110">Zugang vormerken <Arrow /></a>
            <Link href="/anmelden" className="inline-flex min-h-13 items-center justify-center rounded-xl border border-violet-200/20 bg-white/[0.035] px-7 py-3.5 text-sm font-semibold text-violet-100/85 transition hover:border-violet-200/45 hover:bg-white/[0.07]">Zum Workspace</Link>
          </div>
          <div className="mt-10 flex flex-wrap gap-x-7 gap-y-3 text-xs text-violet-100/45">
            <span>Modellunabhängig gedacht</span><span>Kontrollierte Ausführung</span><span>Free-first & BYOK</span>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[610px]">
          <div className="absolute -inset-8 rounded-[2.5rem] bg-gradient-to-br from-violet-600/25 via-fuchsia-500/10 to-indigo-500/20 blur-3xl" />
          <div className="relative overflow-hidden rounded-[1.7rem] border border-violet-200/20 bg-[#100b20]/95 p-4 shadow-[0_30px_100px_rgba(0,0,0,.5),0_0_50px_rgba(139,92,246,.12)] sm:p-6">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
              <div className="flex items-center gap-3"><Mark>⌘</Mark><div><p className="text-sm font-semibold">CTRLON Mission Control</p><p className="mt-0.5 text-[10px] tracking-wide text-violet-100/40">BEISPIELANSICHT · MISSION FLOW</p></div></div>
              <span className="rounded-full border border-emerald-300/20 bg-emerald-300/[0.08] px-3 py-1 text-[10px] text-emerald-200">Kontrolliert</span>
            </div>
            <div className="mt-5 rounded-xl border border-violet-300/15 bg-[#090615] p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-300/65">Dein Auftrag</p>
              <p className="mt-2 text-sm leading-6 text-violet-50">„Analysiere einen Markt, bewerte Chancen und Risiken und erstelle einen Bericht mit belastbaren Quellen.“</p>
            </div>
            <div className="my-5 flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-violet-100/40"><span>Mission Engine</span><span>6 Kernfähigkeiten</span></div>
            <div className="space-y-2.5">
              {["Ziel und Kontext verstehen","Arbeitsplan und Erfolgskriterien","Modelle und Fähigkeiten auswählen","Aufgabe ausführen und dokumentieren","Ergebnis und Quellen überprüfen"].map((item, index) => (
                <div key={item} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3.5 py-3">
                  <Mark>{String(index + 1).padStart(2, "0")}</Mark><span className="flex-1 text-xs text-violet-50/80">{item}</span><span className="h-1.5 w-1.5 rounded-full bg-violet-300/80" />
                </div>
              ))}
            </div>
            <div className="mt-5 grid grid-cols-3 gap-2">
              {[["MODEL HUB","Ressourcen"],["ACTION CONTROL","Regeln"],["MISSION MEMORY","Kontext"]].map(([label, value]) => <div key={label} className="rounded-lg border border-violet-300/10 bg-violet-400/[0.045] p-3"><p className="text-[8px] font-semibold tracking-[0.13em] text-violet-300/65">{label}</p><p className="mt-1 text-[11px] text-violet-100/75">{value}</p></div>)}
            </div>
            <p className="mt-4 text-[10px] leading-5 text-violet-100/35">Schematische Produktdarstellung. Funktionsumfang und Verfügbarkeit werden transparent nach Entwicklungsstand ausgewiesen.</p>
          </div>
        </div>
      </section>

      <section id="produkt" className="relative border-y border-white/[0.06] bg-white/[0.018] px-5 py-24 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionTitle eyebrow="Ein System. Ein Zusammenhang." title="Weniger Tool-Wechsel. Mehr erledigte Arbeit." text="Heute sind Modelle, Agenten, Daten und Automatisierungen über viele Anbieter verteilt. CTRLON bringt die Steuerung in einen gemeinsamen Arbeitsraum." />
          <div className="grid gap-4 md:grid-cols-3">
            {[
              ["Modelle bündeln","Nutze geeignete KI-Modelle über eine zentrale Oberfläche. Der Anbieter ist Ressource, nicht dein Arbeitsprozess.","◈"],
              ["Aufgaben orchestrieren","Aus einem Ziel wird ein strukturierter Ablauf. Schritte, Abhängigkeiten und Zuständigkeiten bleiben sichtbar.","⌘"],
              ["Kontrolle behalten","Du definierst Kosten-, Daten- und Freigaberegeln. Kritische Aktionen brauchen die passende Autorisierung.","◇"],
            ].map(([title, text, symbol]) => <article key={title} className="rounded-2xl border border-violet-200/12 bg-[#100b20]/80 p-7 transition hover:-translate-y-1 hover:border-violet-200/30"><Mark>{symbol}</Mark><h3 className="mt-6 text-xl font-semibold">{title}</h3><p className="mt-3 text-sm leading-7 text-violet-100/55">{text}</p></article>)}
          </div>
        </div>
      </section>

      <section id="ablauf" className="relative px-5 py-24 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionTitle eyebrow="Die CTRLON Mission Engine" title="Vom Gedanken zum überprüfbaren Ergebnis." text="Sechs Fähigkeiten greifen ineinander. Die Mission bleibt dabei in CTRLON verankert, auch wenn Modelle oder Werkzeuge wechseln." />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {capabilities.map((item) => <article key={item.number} className="group rounded-2xl border border-white/[0.08] bg-gradient-to-br from-white/[0.045] to-white/[0.015] p-6 transition hover:border-violet-300/30 hover:bg-violet-300/[0.04]">
              <div className="flex items-center justify-between"><span className="font-mono text-xs text-violet-300/70">{item.number}</span><span className="text-[9px] uppercase tracking-[0.15em] text-violet-100/35">{item.tag}</span></div>
              <h3 className="mt-7 text-2xl font-semibold">{item.title}</h3><p className="mt-3 text-sm leading-7 text-violet-100/55">{item.text}</p>
            </article>)}
          </div>
        </div>
      </section>

      <section id="welten" className="relative border-y border-white/[0.06] bg-[#0d091a] px-5 py-24 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionTitle eyebrow="Eine Plattform. Deine Arbeitswelten." title="Ein intelligenter Arbeitsraum für unterschiedliche Lebensbereiche." text="Ein Konto und eine zentrale Intelligenz. Getrennte Kontexte, passende Regeln und individuelle Arbeitsbereiche." />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {domains.map((domain) => <article key={domain.title} className="rounded-2xl border border-violet-200/12 bg-[#100b20] p-6">
              <Mark>{domain.symbol}</Mark><p className="mt-6 text-[10px] uppercase tracking-[0.2em] text-violet-300/65">{domain.subtitle}</p><h3 className="mt-2 text-2xl font-semibold">{domain.title}</h3><p className="mt-3 text-sm leading-7 text-violet-100/55">{domain.text}</p>
            </article>)}
          </div>
        </div>
      </section>

      <section id="kontrolle" className="relative px-5 py-24 sm:px-8">
        <div className="mx-auto grid max-w-7xl gap-14 lg:grid-cols-[.9fr_1.1fr] lg:items-center">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-violet-300/75">Action Control</p>
            <h2 className="mt-4 text-3xl font-semibold leading-tight sm:text-4xl">Autonomie braucht klare Grenzen.</h2>
            <p className="mt-5 text-base leading-8 text-violet-100/60">CTRLON soll Arbeit selbstständig organisieren können, ohne die Kontrolle über Daten, Kosten oder folgenreiche Aktionen aus der Hand zu geben.</p>
            <a href="#early-access" className="mt-8 inline-flex rounded-xl border border-violet-300/25 bg-violet-400/10 px-5 py-3 text-sm font-semibold text-violet-50 transition hover:bg-violet-400/20">Produkt kennenlernen <Arrow /></a>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {principles.map(([title, text], index) => <article key={title} className="rounded-xl border border-violet-200/12 bg-white/[0.025] p-5"><div className="flex items-center gap-3"><Mark>{String(index + 1).padStart(2, "0")}</Mark><h3 className="font-semibold">{title}</h3></div><p className="mt-4 text-sm leading-6 text-violet-100/55">{text}</p></article>)}
          </div>
        </div>
      </section>

      <section className="relative border-y border-white/[0.06] bg-white/[0.018] px-5 py-24 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionTitle eyebrow="Ein Produkt, das mit dir wächst" title="Was heute entsteht. Was als Nächstes dazukommt." text="CTRLON entwickelt sich in klaren Ausbaustufen. Wir zeigen, was bereits vorhanden ist und was noch aufgebaut wird." />
          <div className="grid gap-4 lg:grid-cols-3">
            <article className="rounded-2xl border border-emerald-300/20 bg-emerald-300/[0.035] p-6"><span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-200">Grundlage vorhanden</span><h3 className="mt-4 text-xl font-semibold">Mission Studio & Model Hub</h3><ul className="mt-4 space-y-3 text-sm leading-6 text-violet-100/65"><li>• Missionen planen und mehrstufig strukturieren</li><li>• Recherche, Analyse und Entwürfe verarbeiten</li><li>• Modellkatalog und Free-first-Auswahl</li><li>• Ergebnisse und Quellen speichern</li></ul></article>
            <article className="rounded-2xl border border-amber-300/20 bg-amber-300/[0.025] p-6"><span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-200">Im Ausbau</span><h3 className="mt-4 text-xl font-semibold">Zuverlässige Ausführung</h3><ul className="mt-4 space-y-3 text-sm leading-6 text-violet-100/65"><li>• Dauerhafte Queue- und Worker-Orchestrierung</li><li>• Wiederaufnahme und Fehlertransparenz</li><li>• Einheitliche Sprach- und Qualitätsregeln</li><li>• Action Control und Mission Memory</li></ul></article>
            <article className="rounded-2xl border border-violet-300/20 bg-violet-300/[0.025] p-6"><span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-200">Ausbauperspektive</span><h3 className="mt-4 text-xl font-semibold">Verbundene Arbeitswelt</h3><ul className="mt-4 space-y-3 text-sm leading-6 text-violet-100/65"><li>• Verifizierte externe Integrationen</li><li>• Individuelle Workspaces und Teamrollen</li><li>• Wiederkehrende Workflows und Trigger</li><li>• Capability-Ökosystem und Marktplatz</li></ul></article>
          </div>
        </div>
      </section>

      <section id="modell" className="relative px-5 py-24 sm:px-8">
        <div className="mx-auto max-w-5xl">
          <SectionTitle eyebrow="Ein faires Geschäftsmodell" title="Du bezahlst für Steuerung. Nicht doppelt für dieselbe KI." text="CTRLON soll den Zugang zu KI vereinfachen. Die Monetarisierung bleibt transparent und trennt Plattformleistung von externen Modellkosten." />
          <div className="grid gap-4 md:grid-cols-2">
            <article className="rounded-2xl border border-violet-200/15 bg-[#100b20] p-7"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">Zugang</p><h3 className="mt-3 text-2xl font-semibold">Free-first & BYOK</h3><p className="mt-3 text-sm leading-7 text-violet-100/55">Kostenlose Modelle und ein eigener API-Schlüssel bleiben zentrale Zugangswege. Ein bestehendes ChatGPT- oder Claude-Abo ist nicht automatisch ein API-Guthaben.</p></article>
            <article className="rounded-2xl border border-violet-200/15 bg-[#100b20] p-7"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">Wertschöpfung</p><h3 className="mt-3 text-2xl font-semibold">CTRLON-Abonnement</h3><p className="mt-3 text-sm leading-7 text-violet-100/55">Einnahmen entstehen durch Komfort, Orchestrierung, Speicher, Automatisierung, Teamfunktionen und optionale CTRLON-Arbeitscredits. Preise und Limits werden vor Verkauf transparent kalkuliert.</p></article>
          </div>
          <p className="mt-5 text-center text-xs text-violet-100/35">Tarife und Kontingente befinden sich in der wirtschaftlichen Validierung. Es werden keine unverbindlichen Konzeptpreise als finale Preise ausgegeben.</p>
        </div>
      </section>

      <section className="relative border-y border-white/[0.06] bg-[#0d091a] px-5 py-24 sm:px-8">
        <div className="mx-auto max-w-4xl">
          <SectionTitle eyebrow="Häufige Fragen" title="Was du über CTRLON wissen solltest." text="Ein klarer Blick auf Anspruch, Nutzung und aktuellen Entwicklungsstand." />
          <div className="space-y-3">{faqs.map(([question, answer]) => <details key={question} className="group rounded-xl border border-violet-200/12 bg-white/[0.025] px-5 py-4"><summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-violet-50">{question}<span className="text-lg text-violet-300 transition group-open:rotate-45">+</span></summary><p className="max-w-3xl pb-1 pt-4 text-sm leading-7 text-violet-100/60">{answer}</p></details>)}</div>
        </div>
      </section>

      <section id="early-access" className="relative px-5 py-24 sm:px-8">
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[28rem] w-[48rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-600/15 blur-[120px]" />
        <div className="relative mx-auto max-w-3xl rounded-[1.8rem] border border-violet-200/20 bg-[#100b20]/90 p-7 shadow-[0_24px_90px_rgba(0,0,0,.35)] sm:p-10">
          <div className="text-center"><p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-violet-300/75">CTRLON EARLY ACCESS</p><h2 className="mt-4 text-3xl font-semibold sm:text-4xl">Mach deine KI zu einem System, das für dich arbeitet.</h2><p className="mx-auto mt-5 max-w-xl text-sm leading-7 text-violet-100/60">Trage dich ein und erfahre, wenn neue Funktionen und Testzugänge verfügbar werden.</p></div>
          <div className="mt-8"><WaitlistForm /></div>
        </div>
      </section>

      <footer className="relative border-t border-violet-200/10 px-5 py-10 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
          <div><Link href="/" className="inline-flex items-center gap-3"><Image src="/logo.png" alt="CTRLON" width={46} height={40} className="h-9 w-auto" /><span className="text-xs font-semibold tracking-[0.2em] text-violet-100/60">YOUR WORLD. ONE INTELLIGENCE.</span></Link><p className="mt-4 max-w-md text-xs leading-6 text-violet-100/35">Die zentrale Steuerungs- und Ausführungsebene für Modelle, Agenten und digitale Arbeit.</p></div>
          <div className="flex flex-wrap gap-x-6 gap-y-3 text-xs text-violet-100/45"><a href="#produkt" className="hover:text-white">Produkt</a><a href="#kontrolle" className="hover:text-white">Kontrolle</a><a href="#modell" className="hover:text-white">Geschäftsmodell</a><Link href="/anmelden" className="hover:text-white">Anmelden</Link><Link href="/impressum" className="hover:text-white">Impressum</Link><Link href="/datenschutz" className="hover:text-white">Datenschutz</Link></div>
        </div>
        <p className="mx-auto mt-8 max-w-7xl text-[10px] text-violet-100/25">© 2026 CTRLON. Alle Rechte vorbehalten.</p>
      </footer>
    </main>
  );
}
