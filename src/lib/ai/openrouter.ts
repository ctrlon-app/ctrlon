const OPENROUTER_API_URL = "https://openrouter.ai/api/v1";

export type OpenRouterModel = {
  id: string;
  name: string;
  description?: string;
  context_length?: number;
  pricing?: { prompt?: string; completion?: string };
  architecture?: { modality?: string; input_modalities?: string[]; output_modalities?: string[] };
  supported_parameters?: string[];
  endpoints?: string[];
};

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export class AIProviderError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = "AIProviderError";
  }
}

function getApiKey() {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) {
    throw new AIProviderError("Der OpenRouter-Zugang ist noch nicht konfiguriert.", 503, "provider_not_configured");
  }
  return key;
}

export async function listOpenRouterModels(): Promise<OpenRouterModel[]> {
  const response = await fetch(`${OPENROUTER_API_URL}/models`, {
    headers: { "Accept": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new AIProviderError("Die Modellliste von OpenRouter ist derzeit nicht erreichbar.", 502, "model_catalog_unavailable");
  }

  const payload: unknown = await response.json();
  if (!payload || typeof payload !== "object" || !("data" in payload) || !Array.isArray(payload.data)) {
    throw new AIProviderError("OpenRouter hat eine unerwartete Modellliste geliefert.", 502, "invalid_model_catalog");
  }

  const models = (payload.data as OpenRouterModel[])
    .filter((model) => typeof model.id === "string" && typeof model.name === "string");
  const isKnownFree = (model: OpenRouterModel) => {
    const prompt = Number(model.pricing?.prompt);
    const completion = Number(model.pricing?.completion);
    return Number.isFinite(prompt) && Number.isFinite(completion) && prompt === 0 && completion === 0;
  };

  return models
    .sort((a, b) => Number(isKnownFree(b)) - Number(isKnownFree(a)) || a.name.localeCompare(b.name))
    .slice(0, 200);
}


export async function getVerifiedFreeChatModel(): Promise<OpenRouterModel> {
  // Free model IDs can change or disappear. Prefer known chat routes, but
  // verify zero pricing and text input/output against the live catalogue.
  const models = await listOpenRouterModels();
  const candidates = [
    "meta/muse-ember-1.1:free",
    "nvidia/nemotron-3-ultra-550b-a55b:free",
    "openrouter/free",
  ];
  for (const id of candidates) {
    const model = models.find((item) => item.id === id);
    if (!model) continue;
    const prompt = Number(model.pricing?.prompt);
    const completion = Number(model.pricing?.completion);
    if (
      Number.isFinite(prompt) && Number.isFinite(completion)
      && prompt === 0 && completion === 0
      && model.architecture?.input_modalities?.includes("text")
      && model.architecture?.output_modalities?.includes("text")
      && (model.endpoints?.includes("chat/completions") ?? true)
    ) return model;
  }
  throw new AIProviderError(
    "Kein geprüftes kostenloses Textmodell verfügbar. CTRLON startet keine kostenpflichtige Ausweichroute.",
    503,
    "no_verified_free_chat_model",
  );
}

export async function createOpenRouterCompletion(input: {
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
  reasoningEffort?: "low" | "medium" | "high";
}) {
  const apiKey = getApiKey();
  const response = await fetch(`${OPENROUTER_API_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL ?? "https://ctrlon.app",
      "X-Title": "CTRLON",
    },
    body: JSON.stringify({
      model: input.model,
      messages: input.messages,
      max_tokens: input.maxTokens ?? 1200,
      stream: false,
      ...(input.reasoningEffort ? { reasoning: { effort: input.reasoningEffort } } : {}),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(35000),
  });

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const providerMessage = payload && typeof payload === "object" && "error" in payload
      && payload.error && typeof payload.error === "object" && "message" in payload.error
      && typeof payload.error.message === "string"
      ? payload.error.message
      : "Die Modellanfrage ist fehlgeschlagen.";
    const status = response.status === 401 ? 502 : response.status;
    throw new AIProviderError(providerMessage, status, response.status === 401 ? "provider_auth_failed" : "provider_request_failed");
  }

  if (!payload || typeof payload !== "object" || !("choices" in payload) || !Array.isArray(payload.choices)) {
    throw new AIProviderError("Das Modell hat keine verwertbare Antwort geliefert.", 502, "invalid_model_response");
  }

  const firstChoice = payload.choices[0] as { message?: { content?: unknown } } | undefined;
  const content = firstChoice?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new AIProviderError("Das Modell hat eine leere Antwort geliefert.", 502, "empty_model_response");
  }

  const usage = "usage" in payload ? payload.usage : undefined;
  return {
    content,
    usage: usage && typeof usage === "object" ? usage : null,
  };
}
