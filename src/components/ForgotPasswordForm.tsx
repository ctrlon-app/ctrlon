"use client";

import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const supabase = createClient();
      const { error: authError } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: `${window.location.origin}/auth/callback?next=/passwort-zuruecksetzen`,
        }
      );
      if (authError) throw authError;
      setSent(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Anfrage fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-violet-300/15 bg-[#0F0A26]/95 p-8">
      <h1 className="text-2xl font-bold text-white">Passwort zurücksetzen</h1>
      {sent ? (
        <p className="mt-4 text-violet-100/70">
          Wenn ein Konto zu dieser Adresse existiert, erhältst du eine E-Mail mit einem Link zum Zurücksetzen des Passworts.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-4">
          <p className="text-sm text-violet-100/60">
            Gib deine Konto-E-Mail-Adresse ein.
          </p>
          <input
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="E-Mail-Adresse"
            className="w-full rounded-xl border border-violet-300/20 bg-[#120d2e] px-4 py-3 text-white outline-none focus:border-violet-400"
          />
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <button
            disabled={busy}
            className="w-full rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-3 font-semibold text-white disabled:opacity-60"
          >
            {busy ? "Wird gesendet …" : "Link anfordern"}
          </button>
        </form>
      )}
      <Link href="/anmelden" className="mt-6 inline-block text-sm text-violet-300 underline">
        Zurück zur Anmeldung
      </Link>
    </div>
  );
}
