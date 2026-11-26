"use client";
import { useEffect, useState } from "react";

const INTERESTS = ["KI-Modelle", "Agenten", "Wissen", "Workflows"];

export default function WaitlistForm() {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/waitlist")
      .then((r) => r.json())
      .then((d) => setLeft(Math.max(d.limit - d.count, 0)))
      .catch(() => {});
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("loading");
    const f = new FormData(e.currentTarget);
    const res = await fetch("/api/waitlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: f.get("email"),
        name: f.get("name"),
        usage_type: f.get("usage_type") || undefined,
        interest: f.getAll("interest"),
        consent: f.get("consent") === "on",
        website: f.get("website"),
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setState("done");
      setMsg(
        data.already
          ? "Du stehst bereits auf der Liste."
          : "Geschafft! Du stehst auf der Warteliste."
      );
    } else {
      setState("error");
      setMsg(data.error ?? "Fehler. Bitte versuche es erneut.");
    }
  }

  if (state === "done") {
    return (
      <p className="rounded-xl border border-cyan-500/40 p-6 text-cyan-300">{msg}</p>
    );
  }

  const input =
    "w-full rounded-lg border border-white/15 bg-white/5 px-4 py-3 outline-none focus:border-cyan-400";

  return (
    <form onSubmit={onSubmit} className="space-y-4 text-left">
      {left !== null && (
        <p className="text-sm text-cyan-300">
          Noch {left} von 100 Founding-Member-Plätzen frei.
        </p>
      )}
      <input name="email" type="email" required placeholder="E-Mail-Adresse" className={input} />
      <input name="name" placeholder="Name (optional)" className={input} />
      <select name="usage_type" className={input} defaultValue="">
        <option value="">Nutzung (optional)</option>
        <option value="privat">Privat</option>
        <option value="team">Team</option>
        <option value="unternehmen">Unternehmen</option>
      </select>
      <fieldset className="flex flex-wrap gap-3 text-sm">
        {INTERESTS.map((i) => (
          <label key={i} className="flex items-center gap-2">
            <input type="checkbox" name="interest" value={i} /> {i}
          </label>
        ))}
      </fieldset>
      <input name="website" tabIndex={-1} autoComplete="off" className="hidden" />
      <label className="flex items-start gap-2 text-xs text-white/70">
        <input type="checkbox" name="consent" required className="mt-1" />
        <span>
          Ich willige ein, dass CTRLON meine Daten zur Information über den Start
          verarbeitet. Details in der{" "}
          <a href="/datenschutz" className="underline">
            Datenschutzerklärung
          </a>
          .
        </span>
      </label>
      <button
        disabled={state === "loading"}
        className="w-full rounded-lg bg-cyan-400 px-4 py-3 font-semibold text-black hover:bg-cyan-300 disabled:opacity-60"
      >
        {state === "loading" ? "Wird gesendet…" : "Auf die Warteliste"}
      </button>
      {state === "error" && <p className="text-sm text-red-400">{msg}</p>}
    </form>
  );
}
