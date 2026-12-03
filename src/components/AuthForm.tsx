"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import {
  getAuthCallbackUrl,
  getSafeNextPath,
  rememberPostAuthPath,
} from "@/lib/auth/redirect";
import { createClient } from "@/lib/supabase/client";

type Mode = "login" | "register";

export default function AuthForm({ initialMode = "login" }: { initialMode?: Mode }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const router = useRouter();
  const searchParams = useSearchParams();
  const safeNext = getSafeNextPath(searchParams.get("next"));

  const inputClass =
    "w-full rounded-xl border border-violet-300/20 bg-[#120d2e] px-4 py-3 text-white outline-none placeholder:text-violet-200/40 focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30";

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const supabase = createClient();

      if (mode === "register") {
        rememberPostAuthPath(safeNext);
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: fullName.trim() },
            emailRedirectTo: getAuthCallbackUrl(window.location.origin),
          },
        });

        if (authError) throw authError;

        if (data.session) {
          router.replace(safeNext);
          router.refresh();
        } else {
          setMessage(
            "Dein Konto wurde angelegt. Bitte bestätige deine E-Mail-Adresse über den zugesandten Link."
          );
        }
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (authError) throw authError;
        router.replace(safeNext);
        router.refresh();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Anmeldung fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }

  async function signInWithGoogle() {
    setBusy(true);
    setError("");
    try {
      const supabase = createClient();
      rememberPostAuthPath(safeNext);
      const { error: authError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: getAuthCallbackUrl(window.location.origin),
        },
      });
      if (authError) throw authError;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Google-Anmeldung fehlgeschlagen.");
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-violet-300/15 bg-[#0F0A26]/95 p-7 shadow-[0_0_80px_rgba(139,92,246,0.18)] sm:p-8">
      <div className="mb-7 text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.25em] text-violet-300/70">
          CTRLON ACCOUNT
        </p>
        <h1 className="mt-3 text-3xl font-bold text-white">
          {mode === "login" ? "Willkommen zurück." : "Konto erstellen."}
        </h1>
        <p className="mt-2 text-sm text-violet-100/60">
          {mode === "login"
            ? "Melde dich an, um CTRLON zu nutzen."
            : "Erstelle deinen persönlichen CTRLON-Zugang."}
        </p>
      </div>

      <button
        type="button"
        onClick={signInWithGoogle}
        disabled={busy}
        className="w-full rounded-xl border border-violet-300/20 bg-white px-4 py-3 font-semibold text-[#171326] transition hover:bg-violet-50 disabled:opacity-60"
      >
        Mit Google fortfahren
      </button>

      <div className="my-6 flex items-center gap-3 text-xs text-violet-100/40">
        <span className="h-px flex-1 bg-violet-300/15" />
        ODER MIT E-MAIL
        <span className="h-px flex-1 bg-violet-300/15" />
      </div>

      <form onSubmit={submit} className="space-y-4">
        {mode === "register" && (
          <input
            className={inputClass}
            type="text"
            autoComplete="name"
            placeholder="Name (optional)"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
          />
        )}
        <input
          className={inputClass}
          type="email"
          autoComplete="email"
          required
          placeholder="E-Mail-Adresse"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <input
          className={inputClass}
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          minLength={8}
          required
          placeholder="Passwort (mindestens 8 Zeichen)"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />

        {mode === "login" && (
          <div className="text-right">
            <Link
              href="/passwort-vergessen"
              className="text-sm text-violet-300 underline decoration-violet-300/40 underline-offset-4 hover:text-white"
            >
              Passwort vergessen?
            </Link>
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-red-400/20 bg-red-500/10 p-3 text-sm text-red-300">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="rounded-lg border border-emerald-400/20 bg-emerald-500/10 p-3 text-sm text-emerald-200">
            {message}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-60"
        >
          {busy
            ? "Bitte warten …"
            : mode === "login"
              ? "Anmelden"
              : "Konto erstellen"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-violet-100/60">
        {mode === "login" ? "Noch kein Konto?" : "Du hast bereits ein Konto?"}{" "}
        <button
          type="button"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setError("");
            setMessage("");
          }}
          className="font-semibold text-violet-300 underline underline-offset-4 hover:text-white"
        >
          {mode === "login" ? "Registrieren" : "Anmelden"}
        </button>
      </p>
    </div>
  );
}
