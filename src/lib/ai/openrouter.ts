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
  fallbackModels?: string[];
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

export async function listOpenRouterModels(query?: string, timeoutMs = 15000): Promise<OpenRouterModel[]> {
  const params = new URLSearchParams({
    output_modalities: "text",
    input_modalities: "text",
    endpoints: "/api/v1/chat/completions",
    limit: "100",
    sort: "newest",
  });
  if (query) params.set("q", query);

  const response = await fetch(`${OPENROUTER_API_URL}/models?${params.toString()}`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new AIProviderError("Die Modellliste von OpenRouter ist derzeit nicht erreichbar.", 502, "model_catalog_unavailable");
  }

  const payload: unknown = await response.json();
  if (!payload || typeof payload !== "object" || !("data" in payload) || !Array.isArray(payload.data)) {
    throw new AIProviderError("OpenRouter hat eine unerwartete Modellliste geliefert.", 502, "invalid_model_catalog");
  }

  return (payload.data as OpenRouterModel[])
    .filter((model) => typeof model.id === "string" && typeof model.name === "string");
}

async function hasHealthyFreeChatEndpoint(modelId: string): Promise<boolean> {
  try {
    const response = await fetch(`${OPENROUTER_API_URL}/models/${modelId}/endpoints`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return false;
    const payload = await response.json() as {
      data?: {
        endpoints?: Array<{
          status?: number;
          uptime_last_30m?: number | null;
          pricing?: { prompt?: string; completion?: string };
        }>;
      };
    };
    return (payload.data?.endpoints ?? []).some((endpoint) => {
      const prompt = Number(endpoint.pricing?.prompt);
      const completion = Number(endpoint.pricing?.completion);
      const uptime = endpoint.uptime_last_30m;
      return endpoint.status === 0
        && Number.isFinite(prompt) && Number.isFinite(completion)
        && prompt === 0 && completion === 0
        && (uptime == null || uptime >= 80);
    });
  } catch {
    return false;
  }
}

export async function getVerifiedFreeChatModel(): Promise<OpenRouterModel> {
  const preferredQueries = [
    "google/gemma-4-31b-it",
    "z-ai/glm-5.3",
    "recursive/flint-v1.1",
    "nvidia/nemotron-3.5-lightning",
    "meta/muse-ember-1.1",
    "nvidia/nemotron-3-ultra-550b-a55b",
    "nvidia/nemotron-3.5-super-vl",
  ];
  const [catalog, ...lookups] = await Promise.all([
    listOpenRouterModels(undefined, 7000).catch(() => []),
    ...preferredQueries.map((query) => listOpenRouterModels(query, 3000).catch(() => [])),
  ]);
  const allCatalog = [...new Map([...lookups.flat(), ...catalog].map((model) => [model.id, model])).values()];
  const isVerifiedTextFreeModel = (model: OpenRouterModel) => {
    const id = model.id.toLowerCase();
    const nonGenerative = /toolcall|decider|raven|span|embedding|rerank|image|video|audio|speech|tts|whisper|lyria/i.test(id + " " + model.name.toLowerCase());
    const prompt = Number(model.pricing?.prompt);
    const completion = Number(model.pricing?.completion);
    return id.endsWith(":free") && !nonGenerative
      && Number.isFinite(prompt) && Number.isFinite(completion)
      && prompt === 0 && completion === 0
      && (model.architecture?.input_modalities?.includes("text") ?? false)
      && (model.architecture?.output_modalities?.includes("text") ?? false);
  };

  const byId = new Map(allCatalog.filter(isVerifiedTextFreeModel).map((model) => [model.id, model]));
  const preferredIds = [
    "google/gemma-4-31b-it:free",
    "z-ai/glm-5.3:free",
    "recursive/flint-v1.1:free",
    "nvidia/nemotron-3.5-lightning:free",
    "meta/muse-ember-1.1:free",
    "nvidia/nemotron-3-ultra-550b-a55b:free",
    "nvidia/nemotron-3.5-super-vl:free",
  ];
  const preferred = preferredIds.map((id) => byId.get(id)).filter((model): model is OpenRouterModel => Boolean(model));
  const additional = allCatalog.filter(isVerifiedTextFreeModel).filter((model) => !preferredIds.includes(model.id));
  const candidates = [...preferred, ...additional].slice(0, 8);
  const health = await Promise.all(candidates.map((model) => hasHealthyFreeChatEndpoint(model.id)));
  const verifiedModels = candidates.filter((_, index) => health[index]).slice(0, 4);

  if (verifiedModels.length > 0) {
    return { ...verifiedModels[0], fallbackModels: verifiedModels.slice(1).map((model) => model.id) };
  }

  return {
    id: "openrouter/free",
    name: "OpenRouter Free Models Router",
    pricing: { prompt: "0", completion: "0" },
    architecture: { input_modalities: ["text"], output_modalities: ["text"] },
    endpoints: ["/api/v1/chat/completions"],
  };
}
export type OpenRouterKeyUsage = {
  isFreeTier?: boolean;
  freeModelDailyRequests?: { used: number; limit: number; remaining: number };
  limit?: number | null;
  limitRemaining?: number | null;
  limitReset?: string | null;
};

export async function getOpenRouterKeyUsage(): Promise<OpenRouterKeyUsage | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;
  const response = await fetch(`${OPENROUTER_API_URL}/key`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(4000),
  });
  const payload = await response.json().catch(() => null) as {
    data?: {
      is_free_tier?: boolean;
      free_model_daily_requests?: { used?: number; limit?: number; remaining?: number };
      limit?: number | null;
      limit_remaining?: number | null;
      limit_reset?: string | null;
    };
  } | null;
  if (!response.ok || !payload?.data) throw new Error("OpenRouter-Key-Metadaten konnten nicht geladen werden.");
  const daily = payload.data.free_model_daily_requests;
  return {
    isFreeTier: payload.data.is_free_tier,
    freeModelDailyRequests: daily && typeof daily.used === "number" && typeof daily.limit === "number" && typeof daily.remaining === "number"
      ? { used: daily.used, limit: daily.limit, remaining: daily.remaining }
      : undefined,
    limit: payload.data.limit,
    limitRemaining: payload.data.limit_remaining,
    limitReset: payload.data.limit_reset,
  };
}

export async function createOpenRouterCompletion(input: {
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
  reasoningEffort?: "low" | "medium" | "high";
  responseFormat?: "json_object";
  validateContent?: (content: string) => boolean;
  fallbackModels?: string[];
}) {
  const apiKey = getApiKey();
  let response: Response;
  try {
    response = await fetch(`${OPENROUTER_API_URL}/chat/completions`, {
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
      ...(input.reasoningEffort ? { reasoning: { effort: input.reasoningEffort, exclude: true } } : {}),
      ...(input.responseFormat ? { response_format: { type: input.responseFormat } } : {}),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(6_000),
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    throw new AIProviderError(
      timedOut ? "Der kostenlose Modellendpunkt hat nicht rechtzeitig geantwortet." : "Der kostenlose Modellendpunkt war vorübergehend nicht erreichbar.",
      504,
      timedOut ? "provider_timeout" : "provider_network_error",
    );
  }

  const payload: unknown = await response.json().catch(() => null);
  const describeProviderError = (errorValue: unknown, fallback: string) => {
    if (!errorValue || typeof errorValue !== "object") return fallback;
    const error = errorValue as Record<string, unknown>;
    const metadata = error.metadata && typeof error.metadata === "object"
      ? error.metadata as Record<string, unknown>
      : {};
    const provider = typeof metadata.provider_name === "string" ? metadata.provider_name : undefined;
    const rawProviderCode = metadata.provider_error_code ?? metadata.provider_code;
    const providerCode = typeof rawProviderCode === "string" || typeof rawProviderCode === "number"
      ? String(rawProviderCode)
      : typeof error.code === "string" || typeof error.code === "number"
        ? String(error.code)
        : undefined;
    const rawValue = metadata.raw;
    const raw = typeof rawValue === "string"
      ? rawValue.slice(0, 220)
      : rawValue && typeof rawValue === "object"
        ? JSON.stringify(rawValue).slice(0, 220)
        : undefined;
    const message = typeof error.message === "string" ? error.message.slice(0, 220) : fallback;
    return [provider, message, providerCode ? "provider_code=" + providerCode : undefined, raw].filter(Boolean).join(" | ").slice(0, 500);
  };

  const classifyRateLimit = async (errorValue: unknown, fallback: string, httpStatus: number) => {
    const error = errorValue && typeof errorValue === "object" ? errorValue as Record<string, unknown> : {};
    const metadata = error.metadata && typeof error.metadata === "object" ? error.metadata as Record<string, unknown> : {};
    const message = describeProviderError(errorValue, fallback);
    const providerName = typeof metadata.provider_name === "string" ? metadata.provider_name : undefined;
    const errorCode = typeof error.code === "number" ? error.code : Number(error.code);
    const freeDailyLimit = message.toLowerCase().includes("free-models-per-day")
      || (!providerName && metadata.error_type === "rate_limit_exceeded" && response.headers.has("x-ratelimit-limit"));
    if (freeDailyLimit) {
      const usage = await getOpenRouterKeyUsage().catch(() => null);
      const daily = usage?.freeModelDailyRequests;
      const usageText = daily
        ? ` OpenRouter-Zähler: ${daily.used}/${daily.limit}, verbleibend ${daily.remaining}.`
        : "";
      return new AIProviderError(message + usageText, 429, "free_model_daily_limit_reached");
    }
    const providerRateLimited = httpStatus === 429 || errorCode === 429;
    return new AIProviderError(message, providerRateLimited ? 429 : 502, providerRateLimited ? "provider_rate_limited" : "provider_request_failed");
  };

  if (!response.ok) {
    const errorValue = payload && typeof payload === "object" && "error" in payload ? payload.error : undefined;
    if (response.status === 401) {
      throw new AIProviderError(describeProviderError(errorValue, "OpenRouter-Authentifizierung fehlgeschlagen."), 502, "provider_auth_failed");
    }
    throw await classifyRateLimit(errorValue, "Die Modellanfrage ist fehlgeschlagen (HTTP " + response.status + ").", response.status);
  }

  if (payload && typeof payload === "object" && "error" in payload) {
    throw await classifyRateLimit(payload.error, "OpenRouter meldete einen Modellfehler.", response.status);
  }

  if (!payload || typeof payload !== "object" || !("choices" in payload) || !Array.isArray(payload.choices) || payload.choices.length === 0) {
    const root = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
    const responseId = typeof root.id === "string" ? root.id : response.headers.get("x-generation-id") ?? undefined;
    const responseModel = typeof root.model === "string" ? root.model : input.model;
    const responseKeys = Object.keys(root).slice(0, 12).join(",");
    throw new AIProviderError(
      "OpenRouter lieferte keine Chat-Choice (HTTP " + response.status + ", response_model=" + responseModel
        + ", generation_id=" + (responseId ?? "unbekannt") + ", payload_keys=" + (responseKeys || "keine") + ").",
      502,
      "invalid_model_response",
    );
  }

  const root = payload as Record<string, unknown>;
  const firstChoice = (root.choices as unknown[])[0] as Record<string, unknown>;
  if (firstChoice?.error) {
    throw await classifyRateLimit(firstChoice.error, "OpenRouter meldete einen Fehler in der Modellantwort.", response.status);
  }
  const message = firstChoice?.message && typeof firstChoice.message === "object"
    ? firstChoice.message as Record<string, unknown>
    : {};
  const rawContent = message.content;
  const content = typeof rawContent === "string"
    ? rawContent
    : Array.isArray(rawContent)
      ? rawContent.flatMap((part) => {
          if (!part || typeof part !== "object") return [];
          const item = part as Record<string, unknown>;
          return item.type === "text" && typeof item.text === "string" ? [item.text] : [];
        }).join("\\n")
      : "";

  const finishReason = typeof firstChoice.finish_reason === "string" ? firstChoice.finish_reason : "unknown";
  const refusal = typeof message.refusal === "string" ? message.refusal : undefined;
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls.length : 0;
  const reasoningPresent = (typeof message.reasoning === "string" && message.reasoning.length > 0)
    || (Array.isArray(message.reasoning_details) && message.reasoning_details.length > 0);
  const responseId = typeof root.id === "string" ? root.id : undefined;

  if (!content.trim()) {
    const reason = refusal ? "model_refusal"
      : toolCalls > 0 ? "tool_call_without_text"
      : reasoningPresent ? "reasoning_without_text"
      : finishReason === "length" ? "completion_truncated"
      : "empty_model_response";
    throw new AIProviderError(
      "OpenRouter-Antwort ohne nutzbaren Text (finish_reason=" + finishReason + ", tool_calls=" + toolCalls + ", reasoning=" + reasoningPresent + ").",
      502,
      reason,
    );
  }

  const usage = "usage" in root && root.usage && typeof root.usage === "object" ? root.usage : null;
  return { content, usage, finishReason, responseId, model: typeof root.model === "string" ? root.model : input.model };
}


/**
 * Executes structured mission work only through zero-priced OpenRouter routes.
 * If a selected free endpoint returns reasoning without user-facing text, retry
 * that endpoint without reasoning and then fall back to OpenRouter's free router.
 */
export async function createFreeOpenRouterCompletion(input: {
  preferredModel: string;
  messages: ChatMessage[];
  maxTokens?: number;
  reasoningEffort?: "low" | "medium" | "high";
  responseFormat?: "json_object";
  validateContent?: (content: string) => boolean;
  fallbackModels?: string[];
}) {
  const fallbackCodes = new Set(["reasoning_without_text", "empty_model_response", "tool_call_without_text", "invalid_structured_output"]);
  const models = [...new Set([input.preferredModel, ...(input.fallbackModels ?? []), "openrouter/free"])];
  let lastError: unknown;
  const attemptedModels: string[] = [];
  const failures: string[] = [];

  const requestCompletion = async (model: string, includeReasoning: boolean) => {
    const completion = await createOpenRouterCompletion({
      model,
      messages: input.messages,
      maxTokens: model === "openrouter/free" ? Math.max(input.maxTokens ?? 1200, 6000) : input.maxTokens,
      reasoningEffort: includeReasoning ? (input.reasoningEffort ?? (model === "openrouter/free" ? "low" : undefined)) : undefined,
      responseFormat: undefined,
    });
    if (input.validateContent && !input.validateContent(completion.content)) {
      throw new AIProviderError("Das kostenlose Modell lieferte kein gültiges strukturiertes Ergebnis.", 502, "invalid_structured_output");
    }
    return completion;
  };

  for (const model of models) {
    attemptedModels.push(model);
    try {
      return await requestCompletion(model, true);
    } catch (error) {
      if (!(error instanceof AIProviderError) || error.code === "provider_auth_failed" || error.code === "provider_not_configured" || error.code === "free_model_daily_limit_reached") throw error;
      lastError = error;
      failures.push(model + ": " + error.code + " " + error.message.slice(0, 140));
      if ((input.reasoningEffort || model === "openrouter/free") && fallbackCodes.has(error.code)) {
        try {
          return await requestCompletion(model, false);
        } catch (retryError) {
          if (!(retryError instanceof AIProviderError) || retryError.code === "provider_auth_failed" || retryError.code === "provider_not_configured" || retryError.code === "free_model_daily_limit_reached") throw retryError;
          lastError = retryError;
          failures.push(model + " without reasoning: " + retryError.code + " " + retryError.message.slice(0, 140));
        }
      }
    }
  }

  if (lastError instanceof AIProviderError) {
    throw new AIProviderError("Keine kostenlosen Modellendpunkte liefern derzeit eine nutzbare Antwort. " + failures.join(" | ") + " | Versucht: " + attemptedModels.join(", "), 503, "free_model_unavailable");
  }
  if (lastError instanceof Error) throw lastError;
  throw new AIProviderError("Kein kostenloser Modellendpunkt lieferte nutzbaren Text.", 502, "free_model_unavailable");
}
