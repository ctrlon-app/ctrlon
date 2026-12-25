"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { inputBase, buttonBase, sectionBase, glow, liquid } from "@/lib/styles";

const INTERESTS = ["KI-Modelle", "Agenten", "Wissen", "Workflows"];

export default function WaitlistForm() {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const [limit, setLimit] = useState<number>(100);

  useEffect(() => {
    fetch("/api/waitlist")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        const parsedLimit = Number(d.limit);
        const parsedCount = Number(d.count);
        if (Number.isFinite(parsedLimit) && parsedLimit > 0 && Number.isFinite(parsedCount)) {
          setLimit(parsedLimit);
          setLeft(Math.max(parsedLimit - parsedCount, 0));
        }
      })
      .catch(() => {});
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("loading");
    setMsg("");
    const f = new FormData(e.currentTarget);

    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: f.get("email"),
          name: f.get("name") || undefined,
          usage_type: f.get("usage_type") || undefined,
          interest: f.getAll("interest"),
          consent: f.get("consent") === "on",
          website: f.get("website") || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setState("done");
        setMsg(
          data.already
            ? "Du stehst bereits auf der Warteliste."
            : data.message ?? "Geschafft! Du stehst auf der Warteliste."
        );
      } else {
        setState("error");
        setMsg(data.error ?? "Fehler. Bitte versuche es erneut.");
      }
    } catch {
      setState("error");
      setMsg("Verbindungsfehler. Bitte versuche es erneut.");
    }
  }

  const input = `${inputBase.base} ${inputBase.focus} ${inputBase.placeholder}`;
  const loadingGif = "/ctrlon-loader.gif";

  // Determine button text and disabled state
  const isLoading = state === "loading";
  const buttonDisabled = isLoading;
  const buttonLabel = isLoading ? "Wird gesendet…" : "Auf die Warteliste";

  if (state === "done") {
    return (
      <p className={`${sectionBase.base} ${glow.soft}`}>
        {msg}
      </p>
    );
  }

  // state is "idle" | "loading" | "error"
  return (
    <form
      onSubmit={onSubmit}
      className={`${sectionBase.base} ${sectionBase.liquidAccent} space-y-4`}
      aria-busy={isLoading}
    >
      {isLoading && (
        <div className="mb-5 flex flex-col items-center gap-2" role="status" aria-live="polite">
          <Image src={loadingGif} alt="" aria-hidden="true" width={640} height={360} unoptimized className="pointer-events-none h-auto w-full max-w-48" />
          <span className="text-sm text-violet-200">Bitte warten…</span>
        </div>
      )}
      {left !== null && (
        <p className="text-center text-sm font-medium text-violet-300">
          Noch {left} von {limit} Founding-Member-Plätzen frei.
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
      <fieldset className="flex flex-wrap gap-2">
        {INTERESTS.map((i) => (
          <label key={i} className="cursor-pointer">
            <input type="checkbox" name="interest" value={i} className="peer sr-only" />
            <span className="inline-block rounded-full border border-violet-300/20 px-4 py-1.5 text-sm text-violet-100/70 transition peer-checked:border-fuchsia-400 peer-checked:bg-gradient-to-r peer-checked:from-violet-500/40 peer-checked:to-fuchsia-500/40 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-violet-400">
              {i}
            </span>
          </label>
        ))}
      </fieldset>
      <input name="website" tabIndex={-1} autoComplete="off" className="hidden" />
      <label className="flex items-start gap-3 text-xs text-violet-100/60">
        <input
          type="checkbox"
          name="consent"
          required
          className="mt-0.5 h-4 w-4 shrink-0 accent-violet-500"
        />
        <span>
          Ich willige ein, dass CTRLON meine Daten zur Information über den Start
          verarbeitet. Details in der{" "}
          <a href="/datenschutz" className="text-violet-300 underline">
            Datenschutzerklärung
          </a>
          .
        </span>
      </label>
      <button
        disabled={buttonDisabled}
        className={`${buttonBase.base} ${liquid.wave}`}
      >
        {buttonLabel}
      </button>
      {state === "error" && <p className="text-sm text-red-400">{msg}</p>}
    </form>
  );
}