import { Suspense } from "react";
import Link from "next/link";
import AuthForm from "@/components/AuthForm";

export const metadata = {
  title: "Anmelden | CTRLON",
  description: "Bei CTRLON anmelden oder ein Konto erstellen.",
};

export default function SignInPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0B0820] px-5 py-12 text-white">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <Link href="/" className="text-2xl font-bold tracking-[0.2em] text-white">
            CTRLON
          </Link>
        </div>
        <Suspense fallback={<div className="rounded-2xl border border-violet-300/15 p-8 text-center text-violet-100/70">Lade Anmeldung …</div>}>
          <AuthForm />
        </Suspense>
        <p className="mt-6 text-center text-sm text-violet-100/40">
          <Link href="/" className="underline underline-offset-4">Zurück zur Startseite</Link>
        </p>
      </div>
    </main>
  );
}
