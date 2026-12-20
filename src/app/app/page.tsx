import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SignOutButton from "@/components/SignOutButton";

export const metadata = {
  title: "Workspace | CTRLON",
  description: "Dein CTRLON-Arbeitsbereich.",
};

function WorkspaceLoading() {
  return <main className="min-h-screen bg-[#0B0820] px-6 py-10 text-white"><div className="mx-auto max-w-6xl"><p className="text-violet-300/70">CTRLON WORKSPACE</p><p className="mt-8 text-violet-100/60">Deine Sitzung wird geladen …</p></div></main>;
}

async function WorkspaceContent() {
  await connection();
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect("/anmelden");

  const modules = [
    { href: "/app/missions", number: "01", name: "CTRLON Studio", detail: "Recherche-, Analyse- und Arbeitsaufträge planen und ausführen.", status: "Create" },
    { href: "/app/agents", number: "02", name: "Agentenverwaltung", detail: "Agentenrollen und Fähigkeiten speichern. Eine eigenständige Agentenausführung ist noch nicht aktiviert.", status: "Registry" },
    { href: "/app/workflows", number: "03", name: "Workflow Studio", detail: "Prozessdefinitionen als Entwurf anlegen und verwalten. Eine automatische Workflow-Ausführung folgt später.", status: "Draft" },
    { href: "/app/plugins", number: "04", name: "Plugin Studio", detail: "Verfügbare Integrationen ansehen und vormerken. Externe Verbindungen sind noch nicht aktiv.", status: "Catalog" },
    { href: "/app/models", number: "05", name: "KI-Modellverwaltung", detail: "Provider verbinden, Modelle auswählen und Verbindungen testen.", status: "Model Hub" },
  ];

  return <main className="min-h-screen bg-[#0B0820] px-5 py-8 text-white md:px-8">
    <div className="mx-auto max-w-6xl">
      <header className="flex items-center justify-between border-b border-violet-300/15 pb-6">
        <Link href="/" aria-label="CTRLON Startseite" className="group flex items-center gap-3 rounded-xl px-2 py-1 hover:shadow-[0_0_26px_rgba(139,92,246,0.28)]"><Image src="/logo.png" alt="CTRLON" width={58} height={50} priority className="h-12 w-auto drop-shadow-[0_0_18px_rgba(139,92,246,0.45)]" /><span className="text-xs font-medium tracking-[0.22em] text-violet-100/70 group-hover:text-white">CONTROL YOUR AI.</span></Link>
        <div className="flex items-center gap-4"><span className="hidden text-sm text-violet-100/50 sm:inline">{user.email}</span><SignOutButton /></div>
      </header>
      <section className="py-12 md:py-16">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-violet-300/70">THE INTELLIGENCE BEHIND EVERY OUTCOME</p>
        <h1 className="mt-4 text-4xl font-bold md:text-5xl">Was möchtest du erschaffen?</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-violet-100/60">Beschreibe dein Ziel. CTRLON entwickelt daraus ein konkretes Ergebnis, das du direkt ansehen und weiterverwenden kannst.</p>
      </section>
      <section className="mb-8"><Link href="/app/missions" className="ctrlon-panel group flex flex-wrap items-center justify-between gap-6 rounded-2xl p-7"><div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-300/70">START HERE · CTRLON STUDIO</p><h2 className="mt-3 text-2xl font-semibold">Starte deine erste Mission.</h2><p className="mt-2 max-w-2xl text-sm text-violet-100/60">Ein Auftrag. Ein strukturierter Arbeitsplan. Recherche, Analyse und nachvollziehbare Ergebnisse.</p></div><span className="rounded-xl bg-violet-500 px-5 py-3 text-sm font-semibold text-white group-hover:bg-violet-400">Mission starten →</span></Link></section>
      <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {modules.map((module) => <Link key={module.href} href={module.href} className="ctrlon-panel group rounded-2xl p-6">
          <div className="flex items-center justify-between"><span className="text-xs tracking-[0.2em] text-violet-300/70">{module.number}</span><span className="rounded-full border border-violet-300/25 bg-violet-400/5 px-3 py-1 text-[11px] text-violet-100">{module.status}</span></div>
          <h2 className="mt-8 text-xl font-semibold group-hover:text-violet-100">{module.name}</h2>
          <p className="mt-3 min-h-12 text-sm leading-relaxed text-violet-100/65">{module.detail}</p>
          <p className="mt-6 text-sm font-medium text-violet-200">Öffnen <span aria-hidden="true">→</span></p>
        </Link>)}
      </section>
      <section className="ctrlon-panel ctrlon-panel--featured mt-8 rounded-2xl p-6 md:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-200/85">MISSION ENGINE</p>
        <h2 className="mt-3 text-2xl font-semibold">Der Missionszyklus</h2>
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {["Understand","Strategize","Orchestrate","Adapt","Verify"].map((step,index)=><div key={step} className="rounded-xl border border-violet-300/15 bg-[#090619]/75 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"><span className="text-xs text-violet-300/75">0{index+1}</span><p className="mt-2 font-semibold">{step}</p></div>)}
        </div>
        <p className="mt-5 text-sm leading-relaxed text-violet-100/60">Missionen werden über die Hintergrundwarteschlange ausgeführt und mit ihren Arbeitsschritten gespeichert. Agentenrollen, Workflow-Entwürfe und Plugin-Registrierungen lassen sich verwalten; ihre eigenständige Ausführung bzw. externe Verbindung ist noch nicht freigeschaltet. Der Modellzugang nutzt aktuell OpenRouter mit kostenloser Modellauswahl.</p>
      </section>
    </div>
  </main>;
}

export default function AppHomePage() {
  return <Suspense fallback={<WorkspaceLoading />}><WorkspaceContent /></Suspense>;
}
