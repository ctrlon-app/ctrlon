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
  const candidates = [
    "meta/muse-ember-1.1:free",
    "nvidia/nemotron-3-ultra-550b-a55b:free",
  ];

  // Probe candidates concurrently. Sequential 15-second catalogue requests
  // could consume 45 seconds before a mission even started its model call.
  const lookups = await Promise.allSettled(
    candidates.map((id) => listOpenRouterModels(id, 7000)),
  );

  const verifiedModels: OpenRouterModel[] = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const lookup = lookups[index];
    if (lookup.status !== "fulfilled") continue;
    const model = lookup.value.find((item) => item.id === candidates[index]);
    if (!model) continue;

    const prompt = Number(model.pricing?.prompt);
    const completion = Number(model.pricing?.completion);
    const hasTextInput = model.architecture?.input_modalities?.includes("text") ?? false;
    const hasTextOutput = model.architecture?.output_modalities?.includes("text") ?? false;
    // The catalogue request itself filters by endpoints=/api/v1/chat/completions.
    // OpenRouter exposes per-provider `endpoints` on a separate endpoint, not
    // on the standard model catalogue object, so checking model.endpoints here
    // would reject every otherwise-valid free chat model.
    if (
      Number.isFinite(prompt) && Number.isFinite(completion)
      && prompt === 0 && completion === 0
      && hasTextInput && hasTextOutput
      && (model.supported_parameters?.includes("response_format") ?? false)
    ) verifiedModels.push(model);
  }

  if (verifiedModels.length > 0) {
    return { ...verifiedModels[0], fallbackModels: verifiedModels.slice(1).map((model) => model.id) };
  }

  // OpenRouter documents this router as a zero-priced route that selects
  // only currently available free models and filters for request capabilities.
  // Use it when named free catalogue entries are unavailable or have rotated.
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
      ...(input.reasoningEffort ? { reasoning: { effort: input.reasoningEffort, exclude: true } } : {}),
      ...(input.responseFormat ? { response_format: { type: input.responseFormat } } : {}),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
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
    const status = response.status === 401 ? 502 : response.status;
    throw new AIProviderError(providerMessage, status, response.status === 401 ? "provider_auth_failed" : "provider_request_failed");
  }

  if (!payload || typeof payload !== "object" || !("choices" in payload) || !Array.isArray(payload.choices) || payload.choices.length === 0) {
    throw new AIProviderError("OpenRouter lieferte keine Chat-Choice.", 502, "invalid_model_response");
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
  const fallbackCodes = new Set(["reasoning_without_text", "empty_model_response", "tool_call_without_text"]);
  const models = [...new Set([input.preferredModel, ...(input.fallbackModels ?? []), "openrouter/free"])];
  let lastError: unknown;

  const requestCompletion = async (model: string, includeReasoning: boolean) => {
    const completion = await createOpenRouterCompletion({
      model,
      messages: input.messages,
      maxTokens: input.maxTokens,
      reasoningEffort: includeReasoning ? input.reasoningEffort : undefined,
      responseFormat: input.responseFormat,
    });
    if (input.validateContent && !input.validateContent(completion.content)) {
      throw new AIProviderError("Das kostenlose Modell lieferte kein gültiges strukturiertes Ergebnis.", 502, "invalid_model_response");
    }
    return completion;
  };

  for (const model of models) {
    try {
      return await requestCompletion(model, true);
    } catch (error) {
      if (!(error instanceof AIProviderError) || (!fallbackCodes.has(error.code) && error.status < 500 && error.status !== 429)) throw error;
      lastError = error;
      if (input.reasoningEffort && fallbackCodes.has(error.code)) {
        try {
          return await requestCompletion(model, false);
        } catch (retryError) {
          if (!(retryError instanceof AIProviderError) || (!fallbackCodes.has(retryError.code) && retryError.status < 500 && retryError.status !== 429)) throw retryError;
          lastError = retryError;
        }
      }
    }
  }

  if (lastError instanceof Error) throw lastError;
  throw new AIProviderError("Kein kostenloser Modellendpunkt lieferte nutzbaren Text.", 502, "free_model_unavailable");
}
