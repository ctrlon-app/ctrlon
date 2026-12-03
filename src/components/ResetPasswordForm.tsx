"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function ResetPasswordForm() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const router = useRouter();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Das Passwort muss mindestens 8 Zeichen lang sein.");
      return;
    }
    if (password !== confirm) {
      setError("Die Passwörter stimmen nicht überein.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const { error: authError } = await supabase.auth.updateUser({ password });
      if (authError) throw authError;
      setDone(true);
      window.setTimeout(() => {
        router.replace("/app");
        router.refresh();
      }, 1200);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Passwort konnte nicht geändert werden.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-violet-300/15 bg-[#0F0A26]/95 p-8">
      <h1 className="text-2xl font-bold text-white">Neues Passwort festlegen</h1>
      {done ? (
        <p role="status" className="mt-4 text-emerald-200">Dein Passwort wurde geändert. Du wirst weitergeleitet.</p>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-4">
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Neues Passwort"
            className="w-full rounded-xl border border-violet-300/20 bg-[#120d2e] px-4 py-3 text-white outline-none focus:border-violet-400"
          />
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            placeholder="Passwort wiederholen"
            className="w-full rounded-xl border border-violet-300/20 bg-[#120d2e] px-4 py-3 text-white outline-none focus:border-violet-400"
          />
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <button disabled={busy} className="w-full rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-3 font-semibold text-white disabled:opacity-60">
            {busy ? "Wird gespeichert …" : "Passwort speichern"}
          </button>
        </form>
      )}
      <Link href="/anmelden" className="mt-6 inline-block text-sm text-violet-300 underline">
        Zur Anmeldung
      </Link>
    </div>
  );
}
