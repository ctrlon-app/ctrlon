"use client";

import { useState } from "react";
import Image from "next/image";
import { inputBase, buttonBase, sectionBase, glow, liquid } from "@/lib/styles";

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

  const input = `${inputBase.base} ${inputBase.focus} ${inputBase.placeholder}`;
  const loadingGif = "/ctrlon-loader.gif";

  // Determine button text and disabled state
  const isLoading = state === "loading";
  const buttonDisabled = isLoading;
  const buttonLabel = isLoading ? "Wird gesendet…" : "Nachricht senden";

  if (state === "done") {
    return (
      <p
        role="status"
        className={`${sectionBase.base} ${glow.soft}`}
      >
        {message}
      </p>
    );
  }

  // state is "idle" | "loading" | "error"
  return (
    <form
      onSubmit={submit}
      className={`${sectionBase.base} ${sectionBase.liquidAccent} space-y-4`}
      aria-busy={isLoading}
    >
      {isLoading && (
        <div className="mb-5 flex flex-col items-center gap-2" role="status" aria-live="polite">
          <Image src={loadingGif} alt="" aria-hidden="true" width={640} height={360} unoptimized className="pointer-events-none h-auto w-full max-w-48" />
          <span className="text-sm text-violet-200">Bitte warten…</span>
        </div>
      )}
      <div>
        <label
          htmlFor="contact-name"
          className={inputBase.label}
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
          className={inputBase.label}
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
          className={inputBase.label}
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
        disabled={buttonDisabled}
        className={`${buttonBase.base} ${liquid.wave}`}
      >
        {buttonLabel}
      </button>

      {state === "error" && (
        <p role="alert" className="text-sm text-red-400">
          {message}
        </p>
      )}
    </form>
  );
}