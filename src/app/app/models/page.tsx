import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import WorkspaceLogo from "@/components/WorkspaceLogo";
import ModelHub from "@/components/ModelHub";

export const metadata = { title: "KI-Modelle | CTRLON" };

async function ModelsContent() {
  await connection();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/anmelden?next=/app/models");

  return <main className="relative min-h-screen bg-[#0B0820] px-5 py-8 text-white md:px-8">
    <WorkspaceLogo />
    <div className="relative z-10 mx-auto max-w-7xl">
      <Link href="/app" className="text-sm text-violet-300 hover:text-white">← Zur Kommandozentrale</Link>
      <header className="mt-8 border-b border-violet-300/15 pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-violet-300/70">CTRLON · MODEL HUB</p>
        <h1 className="mt-3 text-3xl font-bold md:text-4xl">KI-Modellverwaltung</h1>
        <p className="mt-3 max-w-3xl text-violet-100/60">Verbinde externe KI-Modelle zentral und prüfe ihre Erreichbarkeit, bevor sie in Missionen eingesetzt werden.</p>
      </header>
      <div className="mt-8"><ModelHub /></div>
    </div>
  </main>;
}

export default function ModelsPage() {
  return <Suspense fallback={<main className="min-h-screen bg-[#0B0820] p-8 text-white">Modellverwaltung wird geladen …</main>}><ModelsContent /></Suspense>;
}
