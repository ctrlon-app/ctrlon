import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import WorkspaceLogo from "@/components/WorkspaceLogo";
import { createClient } from "@/lib/supabase/server";
import PluginStudio from "@/components/PluginStudio";

export const metadata = {
  title: "Plugin Studio | CTRLON",
  description: "Integrationen und Fähigkeiten verwalten.",
};

async function PluginsContent() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) redirect("/anmelden?next=/app/plugins");

  return (
    <main className="relative min-h-screen bg-[#0B0820] px-5 py-8 text-white md:px-8">
      <WorkspaceLogo />
      <div className="relative z-10 mx-auto max-w-6xl">
        <header className="mb-8 flex items-center justify-between border-b border-violet-300/15 pb-5">
          <Link href="/app" className="text-xl font-bold tracking-[0.2em]">
            CTRLON
          </Link>
          <Link href="/app" className="text-sm text-violet-300 hover:text-white">
            ← Workspace
          </Link>
        </header>
        <PluginStudio />
      </div>
    </main>
  );
}

export default function PluginsPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#0B0820] px-5 py-8 text-white md:px-8">
          <p className="text-violet-300/70">Plugin Studio wird geladen …</p>
        </main>
      }
    >
      <PluginsContent />
    </Suspense>
  );
}
