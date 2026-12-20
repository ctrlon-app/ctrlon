"use client";

import { useState } from "react";

const INTERESTS = ["KI-Modelle", "Agenten", "Wissen", "Workflows"];
const inputClass =
  "w-full rounded-xl border border-violet-300/15 bg-[#120d2e]/80 px-4 py-3 text-white placeholder:text-violet-200/40 outline-none transition focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30";

export default function WaitlistForm() {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("loading");
    setMsg("");
    const form = new FormData(event.currentTarget);

    try {
      const response = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: form.get("email"),
          name: form.get("name"),
          usage_type: form.get("usage_type") || undefined,
          interest: form.getAll("interest"),
          consent: form.get("consent") === "on",
          website: form.get("website"),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Die Anmeldung konnte nicht gespeichert werden.");

      setState("done");
      setMsg(data.message ?? (data.already ? "Du stehst bereits auf der Liste." : "Geschafft! Du stehst auf der Warteliste."));
    } catch (caught) {
      setState("error");
      setMsg(caught instanceof Error ? caught.message : "Verbindung fehlgeschlagen. Bitte versuche es erneut.");
    }
  }

  if (state === "done") {
    return (
      <p role="status" className="rounded-2xl border border-violet-400/40 bg-violet-500/10 p-6 text-center text-violet-200 shadow-[0_0_60px_rgba(139,92,246,0.25)]">
        {msg}
      </p>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-4 rounded-2xl border border-violet-300/15 bg-white/[0.03] p-6 text-left shadow-[0_0_80px_rgba(139,92,246,0.18)] backdrop-blur sm:p-8"
    >
      <div>
        <label htmlFor="waitlist-email" className="mb-2 block text-sm text-violet-100/80">E-Mail-Adresse</label>
        <input id="waitlist-email" name="email" type="email" required autoComplete="email" placeholder="name@unternehmen.de" className={inputClass} />
      </div>
      <div>
        <label htmlFor="waitlist-name" className="mb-2 block text-sm text-violet-100/80">Name (optional)</label>
        <input id="waitlist-name" name="name" autoComplete="name" placeholder="Wie dürfen wir dich ansprechen?" className={inputClass} />
      </div>
      <div>
        <label htmlFor="waitlist-usage" className="mb-2 block text-sm text-violet-100/80">Wie möchtest du CTRLON nutzen?</label>
        <select id="waitlist-usage" name="usage_type" className={inputClass} defaultValue="">
          <option value="">Bitte auswählen</option>
          <option value="privat">Privat</option>
          <option value="team">Im Team</option>
          <option value="unternehmen">Im Unternehmen</option>
        </select>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm text-violet-100/80">Welche Themen interessieren dich?</legend>
        <div className="flex flex-wrap gap-2">
          {INTERESTS.map((interest) => (
            <label key={interest} className="cursor-pointer">
              <input type="checkbox" name="interest" value={interest} className="peer sr-only" />
              <span className="inline-block rounded-full border border-violet-300/20 px-4 py-1.5 text-sm text-violet-100/70 transition peer-checked:border-fuchsia-400 peer-checked:bg-gradient-to-r peer-checked:from-violet-500/40 peer-checked:to-fuchsia-500/40 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-violet-400">
                {interest}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
      <label className="flex items-start gap-3 text-xs leading-5 text-violet-100/60">
        <input type="checkbox" name="consent" required className="mt-0.5 h-4 w-4 shrink-0 accent-violet-500" />
        <span>
          Ich willige ein, dass CTRLON meine Daten zur Information über den Start verarbeitet. Details in der{" "}
          <a href="/datenschutz" className="text-violet-300 underline">Datenschutzerklärung</a>.
        </span>
      </label>
      <button
        disabled={state === "loading"}
        className="min-h-11 w-full rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-60"
      >
        {state === "loading" ? "Wird gesendet …" : "Auf die Warteliste"}
      </button>
      {state === "error" && <p role="alert" className="text-sm text-red-300">{msg}</p>}
    </form>
  );
}
