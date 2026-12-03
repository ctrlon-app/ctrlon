
import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SignOutButton from "@/components/SignOutButton";

export const metadata = {
  title: "Workspace | CTRLON",
  description: "Dein CTRLON-Arbeitsbereich.",
};

function WorkspaceLoading() {
  return (
    <main className="min-h-screen bg-[#0B0820] px-6 py-10 text-white">
      <div className="mx-auto max-w-5xl">
        <p className="text-violet-300/70">CTRLON WORKSPACE</p>
        <p className="mt-8 text-violet-100/60">
          Deine Sitzung wird geladen …
        </p>
      </div>
    </main>
  );
}

async function WorkspaceContent() {
  await connection();

  const supabase = await createClient();

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect("/anmelden");
  }

  return (
    <main className="min-h-screen bg-[#0B0820] px-6 py-10 text-white">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between border-b border-violet-300/15 pb-6">
          <Link href="/" className="text-2xl font-bold tracking-[0.2em]">
            CTRLON
          </Link>
          <SignOutButton />
        </header>

        <section className="py-16">
          <p className="text-sm font-semibold uppercase tracking-[0.25em] text-violet-300/70">
            DEIN WORKSPACE
          </p>

          <h1 className="mt-4 text-4xl font-bold">
            Willkommen
            {user.user_metadata?.full_name
              ? `, ${String(user.user_metadata.full_name)}`
              : ""}
            .
          </h1>

          <p className="mt-4 text-violet-100/65">
            Du bist angemeldet mit {user.email ?? "deinem CTRLON-Konto"}.
          </p>

          <div className="mt-10 rounded-2xl border border-violet-300/15 bg-[#0F0A26]/95 p-8">
            <h2 className="text-xl font-semibold">
              Dein CTRLON-Bereich ist vorbereitet.
            </h2>

            <p className="mt-3 max-w-2xl leading-relaxed text-violet-100/65">
              Die Anmeldung und Sitzungsverwaltung sind integriert.
              Mission Engine, Agentensteuerung und Workflows werden in
              den nächsten Entwicklungsstufen hier angebunden.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}

export default function AppHomePage() {
  return (
    <Suspense fallback={<WorkspaceLoading />}>
      <WorkspaceContent />
    </Suspense>
  );
}
