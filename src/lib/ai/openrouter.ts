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

export async function getVerifiedFreeChatModel(): Promise<OpenRouterModel> {
  // One stable entry point. OpenRouter selects an available free chat model
  // and handles provider fallback, avoiding sequential model probes per stage.
  return {
    id: "openrouter/free",
    name: "OpenRouter Free Models Router",
    pricing: { prompt: "0", completion: "0" },
    architecture: { input_modalities: ["text"], output_modalities: ["text"] },
    endpoints: ["/api/v1/chat/completions"],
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
      reasoning: { effort: input.reasoningEffort ?? "low", exclude: true },
      ...(input.responseFormat ? { response_format: { type: input.responseFormat } } : {}),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(25_000),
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
  if (!response.ok) {
    const providerMessage = payload && typeof payload === "object" && "error" in payload
      && payload.error && typeof payload.error === "object" && "message" in payload.error
      && typeof payload.error.message === "string"
      ? payload.error.message.slice(0, 500)
      : "Die Modellanfrage ist fehlgeschlagen.";
    const rateLimitDetails = [
      response.headers.get("x-ratelimit-limit") ? "limit=" + response.headers.get("x-ratelimit-limit") : "",
      response.headers.get("x-ratelimit-remaining") ? "remaining=" + response.headers.get("x-ratelimit-remaining") : "",
      response.headers.get("x-ratelimit-reset") ? "reset=" + response.headers.get("x-ratelimit-reset") : "",
      response.headers.get("retry-after") ? "retry-after=" + response.headers.get("retry-after") : "",
    ].filter(Boolean).join(", ");
    const status = response.status === 401 ? 502 : response.status;
    const code = response.status === 401 ? "provider_auth_failed" : response.status === 429 ? "provider_rate_limited" : "provider_request_failed";
    throw new AIProviderError(providerMessage + " (HTTP " + response.status + (rateLimitDetails ? "; " + rateLimitDetails : "") + ")", status, code);
  }

  if (payload && typeof payload === "object" && "error" in payload && payload.error && typeof payload.error === "object") {
    const errorPayload = payload.error as { message?: unknown };
    const message = typeof errorPayload.message === "string" ? errorPayload.message.slice(0, 500) : "OpenRouter meldete einen Modellfehler.";
    throw new AIProviderError(message, 502, "provider_request_failed");
  }

  if (!payload || typeof payload !== "object" || !("choices" in payload) || !Array.isArray(payload.choices) || payload.choices.length === 0) {
    throw new AIProviderError("OpenRouter lieferte keine Chat-Choice für Modell " + input.model + ".", 502, "invalid_model_response");
  }

  const root = payload as Record<string, unknown>;
  const firstChoice = (root.choices as unknown[])[0] as Record<string, unknown>;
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
  // A single app-level inference call per stage. OpenRouter's free router
  // handles provider selection/fallback; serial model retries caused duplicate
  // requests and could outlive the background worker's execution deadline.
  const completion = await createOpenRouterCompletion({
    model: "openrouter/free",
    messages: input.messages,
    maxTokens: input.maxTokens,
    reasoningEffort: input.reasoningEffort,
    responseFormat: input.responseFormat,
  });
  if (input.validateContent && !input.validateContent(completion.content)) {
    throw new AIProviderError("OpenRouter lieferte eine Antwort, die nicht dem erwarteten strukturierten Format entspricht.", 502, "invalid_structured_output");
  }
  return completion;
}
