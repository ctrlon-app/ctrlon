"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

type Model = {
  id: string;
  name: string;
  context_length?: number;
  pricing?: { prompt?: string; completion?: string };
};
type ModelCatalog = { configured: boolean; models: Model[]; error?: string };

function pricePerMillion(value?: string) {
  const price = Number(value);
  return Number.isFinite(price) ? price * 1_000_000 : null;
}

export default function ModelHub() {
  const [catalog, setCatalog] = useState<ModelCatalog>({ configured: false, models: [] });
  const [model, setModel] = useState("");
  const [prompt, setPrompt] = useState("Antworte mit einem kurzen Satz auf Deutsch: Die Verbindung zu CTRLON funktioniert.");
  const [allowPaid, setAllowPaid] = useState(false);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingModels, setLoadingModels] = useState(true);

  const selectedModel = useMemo(() => catalog.models.find((item) => item.id === model), [catalog.models, model]);
  const promptPrice = pricePerMillion(selectedModel?.pricing?.prompt);
  const completionPrice = pricePerMillion(selectedModel?.pricing?.completion);
  const knownFree = promptPrice === 0 && completionPrice === 0;
  const priceUnknown = promptPrice === null || completionPrice === null;

  useEffect(() => {
    let active = true;
    void fetch("/api/ai/models", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Modellliste konnte nicht geladen werden.");
        if (active) {
          setCatalog(data);
          if (data.models?.length) setModel(data.models[0].id);
          if (data.error) setError(data.error);
        }
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : "Verbindung fehlgeschlagen.");
      })
      .finally(() => { if (active) setLoadingModels(false); });
    return () => { active = false; };
  }, []);

  async function testConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setAnswer("");
    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: prompt }],
          maxTokens: 300,
          allowPaid: allowPaid && !knownFree,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Modellanfrage fehlgeschlagen.");
      setAnswer(data.content);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Modellanfrage fehlgeschlagen.");
    } finally {
      setLoading(false);
    }
  }

  return <div className="grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
    <section className="ctrlon-panel h-fit rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-300/70">Provider-Verbindung</p>
      <h2 className="mt-2 text-xl font-semibold">OpenRouter</h2>
      <div className="mt-5 flex items-center gap-3">
        <span className={`h-2.5 w-2.5 rounded-full ${catalog.configured ? "bg-emerald-400" : "bg-amber-400"}`} />
        <span className="text-sm text-violet-100/75">{loadingModels ? "Prüfe Verbindung …" : catalog.configured ? "API-Schlüssel hinterlegt" : "API-Schlüssel fehlt"}</span>
      </div>
      <p className="mt-4 text-sm leading-relaxed text-violet-100/55">
        OpenRouter stellt CTRLON einen einheitlichen Zugang zu Modellen von OpenAI, Anthropic und Google bereit. Der Schlüssel bleibt serverseitig und wird nicht im Browser gespeichert.
      </p>
      <div className="mt-5 rounded-xl border border-violet-300/15 bg-[#090619] p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-violet-300/70">Einrichtung</p>
        <p className="mt-2 text-sm text-violet-100/70">In Vercel die Umgebungsvariable <code className="text-violet-200">OPENROUTER_API_KEY</code> für Preview und Production hinterlegen. Danach ist ein neuer Build erforderlich.</p>
      </div>
      <p className="mt-5 text-xs text-violet-100/40">{catalog.models.length} Modelle von OpenAI, Anthropic und Google im Katalog</p>
    </section>

    <section className="ctrlon-panel rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-300/70">Verbindungstest</p>
      <h2 className="mt-2 text-xl font-semibold">Erstes Modell testen</h2>
      <form onSubmit={testConnection}>
        <label className="mt-5 block text-sm text-violet-100/80">KI-Modell</label>
        <select value={model} onChange={(event) => { setModel(event.target.value); setAllowPaid(false); }} disabled={loadingModels || !catalog.models.length}
          className="mt-2 w-full rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white disabled:opacity-50">
          {catalog.models.length ? catalog.models.map((item) => <option key={item.id} value={item.id}>{item.name}</option>) : <option value="">Noch keine Modelle verfügbar</option>}
        </select>
        {selectedModel && <div className="mt-3 rounded-lg border border-violet-300/15 bg-[#090619] p-3 text-xs text-violet-100/60">
          {knownFree ? <span className="text-emerald-300">Laut Provider-Katalog kostenlos</span> : <>
            <span className="font-semibold text-amber-200">Kostenpflichtig oder Preis nicht ausgewiesen</span>
            <p className="mt-1">Eingabe: {promptPrice === null ? "nicht ausgewiesen" : `$${promptPrice.toFixed(4)} / 1 Mio. Token`} · Ausgabe: {completionPrice === null ? "nicht ausgewiesen" : `$${completionPrice.toFixed(4)} / 1 Mio. Token`}</p>
          </>}
        </div>}
        {!knownFree && selectedModel && <label className="mt-4 flex items-start gap-3 text-sm text-violet-100/75">
          <input type="checkbox" checked={allowPaid} onChange={(event) => setAllowPaid(event.target.checked)} className="mt-1 accent-violet-500" />
          <span>Ich bestätige ausdrücklich, dass dieses Modell Kosten verursachen kann und möchte die Testanfrage trotzdem senden.</span>
        </label>}
        <label className="mt-4 block text-sm text-violet-100/80">Testanfrage</label>
        <textarea required maxLength={20000} rows={4} value={prompt} onChange={(event) => setPrompt(event.target.value)}
          className="mt-2 w-full resize-y rounded-xl border border-violet-300/20 bg-[#090619] px-4 py-3 text-white" />
        <button disabled={loading || !catalog.configured || !model || !prompt.trim() || (!knownFree && !allowPaid)}
          className="mt-5 w-full rounded-xl bg-violet-500 px-4 py-3 font-semibold text-white hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-50">
          {loading ? "Modell antwortet …" : "Verbindung testen"}
        </button>
      </form>
      {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
      {answer && <div className="mt-5 rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">Antwort vom Modell</p>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-violet-50">{answer}</p>
      </div>}
    </section>
  </div>;
}
