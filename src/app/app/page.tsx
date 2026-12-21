"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

function formatChatError(error: Error): string {
  const message = error.message.toLowerCase();
  if (message.includes("401") || message.includes("nicht angemeldet")) {
    return "Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.";
  }
  if (message.includes("429") || message.includes("zu viele anfragen")) {
    return "Du hast zu viele Anfragen in kurzer Zeit gesendet. Bitte warte kurz.";
  }
  return "Die Anfrage konnte nicht verarbeitet werden. Bitte versuche es erneut.";
}

export default function ChatPage() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const { messages, sendMessage, status, error, stop, clearError } = useChat({
    transport: new DefaultChatTransport({
      api: "/api/chat",
    }),
  });

  const isLoading = status === "submitted" || status === "streaming";
  const isEmpty = messages.length === 0;
  const isAuthError =
    error !== undefined &&
    (error.message.toLowerCase().includes("401") ||
      error.message.toLowerCase().includes("nicht angemeldet"));

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, status]);

  async function submitMessage() {
    const text = input.trim();
    if (!text || isLoading) {
      return;
    }

    clearError();
    setInput("");
    await sendMessage({ text });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    await submitMessage();
  }

  async function handleKeyDown(
    event: React.KeyboardEvent<HTMLTextAreaElement>
  ) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      await submitMessage();
    }
  }

  async function handleLogout() {
    setSigningOut(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const form = (
    <form
      onSubmit={handleSubmit}
      className="flex items-end gap-3 rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-3 shadow-[0_0_60px_rgba(139,92,246,0.45)] backdrop-blur"
    >
      <textarea
        value={input}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Beschreibe deine Aufgabe … (Enter senden, Shift+Enter Zeilenumbruch)"
        rows={1}
        autoFocus
        className="max-h-40 min-h-[48px] flex-1 resize-y rounded-xl border border-violet-300/20 bg-white/5 px-4 py-3 text-white outline-none placeholder:text-white/30 focus:border-violet-400"
      />

      {isLoading ? (
        <button
          type="button"
          onClick={stop}
          className="rounded-xl border border-violet-300/30 bg-white/10 px-6 py-3 font-semibold text-white transition hover:bg-white/20"
        >
          Stoppen
        </button>
      ) : (
        <button
          type="submit"
          disabled={!input.trim()}
          className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-6 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
        >
          Senden
        </button>
      )}
    </form>
  );

  const errorBanner = error ? (
    <div
      role="alert"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300"
    >
      <span>{formatChatError(error)}</span>
      <div className="flex items-center gap-3">
        {isAuthError ? (
          <Link href="/login" className="font-semibold underline">
            Neu anmelden
          </Link>
        ) : null}
        <button
          type="button"
          onClick={clearError}
          className="text-xs underline opacity-80 hover:opacity-100"
        >
          Schließen
        </button>
      </div>
    </div>
  ) : null;

  return (
    <main className="relative flex min-h-screen flex-col overflow-hidden bg-[#0B0820] px-6 text-white">
      <div className="pointer-events-none absolute left-1/2 top-[-160px] h-[700px] w-[1000px] -translate-x-1/2 rounded-full bg-violet-600/60 blur-[140px]" />
      <div className="pointer-events-none absolute right-[-180px] top-1/3 h-[600px] w-[600px] rounded-full bg-fuchsia-600/35 blur-[140px]" />
      <div className="pointer-events-none absolute left-[-180px] top-2/3 h-[600px] w-[600px] rounded-full bg-indigo-600/40 blur-[140px]" />

      <header className="relative z-10 flex w-full items-center justify-between px-0 py-6 sm:py-8">
        <Link href="/" aria-label="CTRLON Startseite">
          <Image
            src="/ai-logo.png"
            alt="CTRLON"
            width={120}
            height={113}
            priority
            className="h-[4.5rem] w-auto drop-shadow-[0_0_24px_rgba(139,92,246,0.6)] transition hover:brightness-110 sm:h-24"
          />
        </Link>

        <nav className="flex items-center gap-5 text-sm">
          <Link
            href="/"
            className="text-violet-300 transition hover:text-violet-200"
          >
            Zur Startseite
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1.5 text-violet-200 transition hover:bg-white/10 disabled:opacity-50"
          >
            {signingOut ? "Abmelden…" : "Abmelden"}
          </button>
        </nav>
      </header>

      {isEmpty ? (
        <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center pb-32">
          <h1 className="text-center text-3xl font-semibold tracking-tight sm:text-4xl">
            Woran arbeiten{" "}
            <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
              wir heute?
            </span>
          </h1>

          <p className="mb-8 mt-3 text-center text-white/60">
            Beschreibe deine Aufgabe. CTRLON zerlegt sie in klare Schritte.
          </p>

          {errorBanner}
          {form}
        </div>
      ) : (
        <>
          <div className="relative z-10 mx-auto w-full max-w-3xl flex-1 space-y-4 pb-6">
            {messages.map((message) => (
              <div
                key={message.id}
                className={`rounded-2xl border p-5 ${
                  message.role === "user"
                    ? "ml-auto max-w-[85%] border-violet-400/30 bg-violet-500/10"
                    : "border-violet-300/20 bg-[#0F0A26]/95"
                }`}
              >
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
                  {message.role === "user" ? "Du" : "CTRLON"}
                </p>

                <div className="space-y-2 leading-relaxed text-white/90">
                  {message.parts.map((part, index) => {
                    if (part.type === "text") {
                      return (
                        <p key={index} className="whitespace-pre-wrap">
                          {part.text}
                        </p>
                      );
                    }

                    return null;
                  })}
                </div>
              </div>
            ))}

            {isLoading ? (
              <div className="rounded-2xl border border-violet-400/30 bg-violet-500/10 p-5">
                <p className="animate-pulse text-sm text-violet-200">
                  CTRLON denkt …
                </p>
              </div>
            ) : null}

            <div ref={bottomRef} />
          </div>

          <div className="sticky bottom-6 z-10 mx-auto mb-6 w-full max-w-3xl">
            {errorBanner}
            {form}
          </div>
        </>
      )}
    </main>
  );
}
