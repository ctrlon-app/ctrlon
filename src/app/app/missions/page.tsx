import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import WorkspaceLogo from "@/components/WorkspaceLogo";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import MissionConsole from "@/components/MissionConsole";

export const metadata = { title: "Mission Studio | CTRLON" };

async function MissionsContent() {
  await connection();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/anmelden?next=/app/missions");
  return <main className="relative min-h-screen bg-[#0B0820] px-5 py-8 text-white md:px-8">
    <WorkspaceLogo />
    <div className="relative z-10 mx-auto max-w-7xl">
      <Link href="/app" className="text-sm text-violet-300 hover:text-white">← Zur Kommandozentrale</Link>
      <header className="mt-8 border-b border-violet-300/15 pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-violet-300/70">CTRLON · MISSION ENGINE</p>
        <h1 className="mt-3 text-3xl font-bold md:text-4xl">Mission Studio</h1>
        <p className="mt-3 max-w-3xl text-violet-100/60">Definiere ein Ziel. CTRLON speichert den Auftrag, legt den Missionszyklus an und hält den Arbeitsstand nachvollziehbar fest.</p>
      </header>
      <div className="mt-8"><MissionConsole /></div>
    </div>
  </main>;
}

export default function MissionsPage() {
  return <Suspense fallback={<main className="min-h-screen bg-[#0B0820] p-8 text-white">Mission Studio wird geladen …</main>}><MissionsContent /></Suspense>;
}