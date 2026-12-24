"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import BrandLogo from "@/components/BrandLogo";
import { safeNextPath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/client";

const gradientText =
  "bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent";

const ERROR_MESSAGES: Record<string, string> = {
  invalid_link:
    "Der Anmeldelink ist ungültig oder abgelaufen. Bitte fordere einen neuen Link an.",
  missing_code:
    "Der Anmeldelink war unvollständig. Bitte fordere einen neuen Link an.",
  auth_unavailable:
    "Die Anmeldung ist vorübergehend nicht verfügbar. Bitte versuche es später erneut.",
};

function LoginForm() {
  const searchParams = useSearchParams();
  const urlErrorCode = searchParams.get("error");
  const nextPath = safeNextPath(searchParams.get("next"));

  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(
    urlErrorCode ? ERROR_MESSAGES[urlErrorCode] ?? "Anmeldung fehlgeschlagen. Bitte versuche es erneut." : null
  );
  const [loading, setLoading] = useState(false);

  async function sendLink(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    const supabase = createClient();
    const callbackUrl = new URL("/auth/callback", window.location.origin);
    if (nextPath !== "/app") {
      callbackUrl.searchParams.set("next", nextPath);
    }

    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        emailRedirectTo: callbackUrl.toString(),
      },
    });

    setLoading(false);

    if (error) {
      if (error.status === 429 || error.code === "over_email_send_rate_limit") {
        setError("Du hast gerade einen Anmeldelink angefordert. Bitte warte mindestens 60 Sekunden und versuche es dann erneut. Prüfe auch dein Postfach.");
      } else {
        console.error("MAGIC LINK REQUEST FAILED:", error.code ?? error.status ?? "unknown");
        setError("Der Anmeldelink konnte gerade nicht angefordert werden. Bitte versuche es später erneut.");
      }
      return;
    }

    setSent(true);
  }

  if (sent) {
    return (
      <div className="mt-8 rounded-xl border border-violet-300/20 bg-violet-500/10 p-4">
        <p className="text-sm text-violet-200">
          Anmeldelink gesendet. Prüfe dein Postfach und klicke auf den Link.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={sendLink} className="mt-8 space-y-4">
      <div>
        <label
          htmlFor="email"
          className="mb-2 block text-xs font-medium uppercase tracking-wider text-violet-300/70"
        >
          E-Mail-Adresse
        </label>
        <input
          id="email"
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="du@unternehmen.de"
          className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-4 py-3 text-white outline-none transition placeholder:text-white/30 focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30"
        />
      </div>

      <button
        type="submit"
        disabled={loading}
        className="w-full rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-7 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-60"
      >
        {loading ? "Wird gesendet…" : "Anmeldelink senden"}
      </button>

      {error && (
        <p className="rounded-xl border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </p>
      )}
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0B0820] px-6 text-white">
      <div className="pointer-events-none absolute left-1/2 top-0 h-[600px] w-[900px] -translate-x-1/2 rounded-full bg-violet-600/30 blur-[140px]" />
      <div className="pointer-events-none absolute right-[-200px] bottom-[-100px] h-[500px] w-[500px] rounded-full bg-fuchsia-600/15 blur-[140px]" />
      <div className="pointer-events-none absolute left-[-200px] bottom-[100px] h-[500px] w-[500px] rounded-full bg-indigo-600/20 blur-[140px]" />

      <BrandLogo />

      <section className="relative w-full max-w-md">
        <div className="group relative">
          <div className="absolute -inset-px rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 opacity-40 blur-md" />
          <div className="relative rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-8">
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
              Zugang
            </p>
            <h1 className="text-3xl font-bold leading-tight">
              Willkommen <span className={gradientText}>zurück.</span>
            </h1>
            <p className="mt-3 text-sm text-white/60">
              Melde dich mit deiner E-Mail-Adresse an. Wir senden dir einen
              sicheren Anmeldelink.
            </p>

            <Suspense fallback={<div className="mt-8 h-32" />}>
              <LoginForm />
            </Suspense>
          </div>
        </div>
      </section>
    </main>
  );
}
