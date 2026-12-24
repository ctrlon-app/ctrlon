"use client";

import { useState } from "react";

const input =
  "w-full rounded-xl border border-violet-300/20 bg-[#120d2e]/80 px-4 py-3 text-white outline-none transition placeholder:text-violet-200/40 focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30";

export default function ContactForm() {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("loading");
    setMessage("");
    const form = new FormData(event.currentTarget);

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          email: form.get("email"),
          message: form.get("message"),
          consent: form.get("consent") === "on",
          website: form.get("website") || undefined,
        }),
      });
      const payload = await response.json().catch(() => ({}));

      if (response.ok) {
        setState("done");
        setMessage(
          typeof payload.message === "string"
            ? payload.message
            : "Danke! Deine Nachricht ist eingegangen."
        );
        return;
      }

      setState("error");
      setMessage(
        typeof payload.error === "string"
          ? payload.error
          : "Nachricht konnte nicht gesendet werden. Bitte versuche es erneut."
      );
    } catch {
      setState("error");
      setMessage("Verbindungsfehler. Bitte versuche es erneut.");
    }
  }

  if (state === "done") {
    return (
      <p
        role="status"
        className="rounded-2xl border border-violet-400/40 bg-violet-500/10 p-6 text-center text-violet-200 shadow-[0_0_60px_rgba(139,92,246,0.25)]"
      >
        {message}
      </p>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-2xl border border-violet-300/15 bg-white/[0.03] p-6 text-left shadow-[0_0_80px_rgba(139,92,246,0.18)] backdrop-blur sm:p-8"
    >
      <div>
        <label
          htmlFor="contact-name"
          className="mb-2 block text-xs font-medium uppercase tracking-wider text-violet-300/70"
        >
          Name
        </label>
        <input
          id="contact-name"
          name="name"
          required
          maxLength={120}
          autoComplete="name"
          placeholder="Dein Name"
          className={input}
        />
      </div>

      <div>
        <label
          htmlFor="contact-email"
          className="mb-2 block text-xs font-medium uppercase tracking-wider text-violet-300/70"
        >
          E-Mail-Adresse
        </label>
        <input
          id="contact-email"
          name="email"
          type="email"
          required
          maxLength={254}
          autoComplete="email"
          placeholder="du@unternehmen.de"
          className={input}
        />
      </div>

      <div>
        <label
          htmlFor="contact-message"
          className="mb-2 block text-xs font-medium uppercase tracking-wider text-violet-300/70"
        >
          Nachricht
        </label>
        <textarea
          id="contact-message"
          name="message"
          required
          minLength={10}
          maxLength={4000}
          rows={5}
          placeholder="Worum geht es?"
          className={`${input} resize-y`}
        />
      </div>

      <input
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="hidden"
      />

      <label className="flex items-start gap-3 text-xs text-violet-100/60">
        <input
          type="checkbox"
          name="consent"
          required
          className="mt-0.5 h-4 w-4 shrink-0 accent-violet-500"
        />
        <span>
          Ich willige ein, dass CTRLON meine Angaben zur Bearbeitung meiner
          Anfrage verarbeitet. Details in der{" "}
          <a href="/datenschutz" className="text-violet-300 underline">
            Datenschutzerklärung
          </a>
          .
        </span>
      </label>

      <button
        type="submit"
        disabled={state === "loading"}
        className="w-full rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-60"
      >
        {state === "loading" ? "Wird gesendet…" : "Nachricht senden"}
      </button>

      {state === "error" && (
        <p role="alert" className="text-sm text-red-400">
          {message}
        </p>
      )}
    </form>
  );
}
