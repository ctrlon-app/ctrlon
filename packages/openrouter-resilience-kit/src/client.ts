import { OpenRouterError } from "./errors.js";
import { isExplicitlyFreeEndpoint, isHealthyEndpoint } from "./health.js";
import type {
  ChatCompletionInput,
  ChatCompletionResult,
  OpenRouterClientOptions,
  OpenRouterEndpoint,
  OpenRouterKeyUsage,
  OpenRouterModel,
  FallbackCompletionOptions,
} from "./types.js";

const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";

type JsonObject = Record<string, unknown>;

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function providerMessage(payload: unknown, fallback: string): string {
  if (!isRecord(payload) || !isRecord(payload.error)) return fallback;
  const message = payload.error.message;
  return typeof message === "string" ? message.slice(0, 500) : fallback;
}

export class OpenRouterClient {
  private readonly apiKey?: string;
  private readonly baseUrl: string;
  private readonly referer?: string;
  private readonly appName?: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenRouterClientOptions) {
    this.apiKey = options.apiKey?.trim() || undefined;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.referer = options.referer;
    this.appName = options.appName;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchImpl = options.fetch ?? fetch;
  }

  private requireApiKey(): void {
    if (!this.apiKey) {
      throw new OpenRouterError({
        message: "An OpenRouter API key is required for this operation.",
        status: 0,
        code: "api_key_missing",
      });
    }
  }

  private async request(path: string, init: RequestInit = {}): Promise<unknown> {
    let response: Response;

    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          Accept: "application/json",
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
          ...(this.referer ? { "HTTP-Referer": this.referer } : {}),
          ...(this.appName ? { "X-Title": this.appName } : {}),
          ...init.headers,
        },
        signal: init.signal ?? AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === "TimeoutError";
      throw new OpenRouterError({
        message: timedOut ? "The OpenRouter request timed out." : "The OpenRouter request failed before a response was received.",
        status: 0,
        code: timedOut ? "request_timeout" : "network_error",
      });
    }

    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new OpenRouterError({
        message: providerMessage(payload, `OpenRouter returned HTTP ${response.status}.`),
        status: response.status,
        code: response.status === 429 ? "rate_limited" : response.status === 401 ? "authentication_failed" : "request_failed",
      });
    }

    return payload;
  }

  async listModels(query?: string): Promise<OpenRouterModel[]> {
    const params = new URLSearchParams({
      output_modalities: "text",
      input_modalities: "text",
      endpoints: "/api/v1/chat/completions",
      limit: "100",
      sort: "newest",
    });
    if (query) params.set("q", query);

    const payload = await this.request(`/models?${params.toString()}`);
    if (!isRecord(payload) || !Array.isArray(payload.data)) {
      throw new OpenRouterError({
        message: "OpenRouter returned an invalid model catalog.",
        status: 502,
        code: "invalid_model_catalog",
      });
    }

    return payload.data.filter((item): item is OpenRouterModel =>
      isRecord(item) && typeof item.id === "string" && typeof item.name === "string",
    );
  }

  async listEndpoints(modelId: string): Promise<OpenRouterEndpoint[]> {
    const payload = await this.request(`/models/${modelId.split("/").map(encodeURIComponent).join("/")}/endpoints`);
    if (!isRecord(payload) || !isRecord(payload.data) || !Array.isArray(payload.data.endpoints)) {
      throw new OpenRouterError({
        message: "OpenRouter returned invalid endpoint metadata.",
        status: 502,
        code: "invalid_endpoint_metadata",
      });
    }
    return payload.data.endpoints.filter(isRecord) as OpenRouterEndpoint[];
  }

  async getKeyUsage(): Promise<OpenRouterKeyUsage> {
    this.requireApiKey();
    const payload = await this.request("/key");
    if (!isRecord(payload) || !isRecord(payload.data)) {
      throw new OpenRouterError({
        message: "OpenRouter returned invalid API key usage metadata.",
        status: 502,
        code: "invalid_key_usage",
      });
    }

    const data = payload.data;
    const daily = isRecord(data.free_model_daily_requests) ? data.free_model_daily_requests : undefined;
    const freeModelDailyRequests = daily
      && typeof daily.used === "number"
      && typeof daily.limit === "number"
      && typeof daily.remaining === "number"
      ? { used: daily.used, limit: daily.limit, remaining: daily.remaining }
      : undefined;

    return {
      isFreeTier: typeof data.is_free_tier === "boolean" ? data.is_free_tier : undefined,
      freeModelDailyRequests,
      limit: typeof data.limit === "number" || data.limit === null ? data.limit : undefined,
      limitRemaining: typeof data.limit_remaining === "number" || data.limit_remaining === null ? data.limit_remaining : undefined,
      limitReset: typeof data.limit_reset === "string" || data.limit_reset === null ? data.limit_reset : undefined,
    };
  }

  async listHealthyFreeTextModels(options: { minimumUptime?: number } = {}): Promise<OpenRouterModel[]> {
    const models = await this.listModels();
    const candidates = models.filter((model) => {
      const id = model.id.toLowerCase();
      const name = model.name.toLowerCase();
      const excluded = /toolcall|decider|raven|span|embedding|rerank|image|video|audio|speech|tts|whisper|lyria/i.test(`${id} ${name}`);
      const prompt = Number(model.pricing?.prompt);
      const completion = Number(model.pricing?.completion);
      return !excluded
        && id.endsWith(":free")
        && model.pricing?.prompt !== undefined
        && model.pricing?.completion !== undefined
        && Number.isFinite(prompt) && Number.isFinite(completion)
        && prompt === 0 && completion === 0
        && (model.architecture?.input_modalities?.includes("text") ?? false)
        && (model.architecture?.output_modalities?.includes("text") ?? false);
    });

    const checks = await Promise.all(candidates.map(async (model) => {
      try {
        const endpoints = await this.listEndpoints(model.id);
        return endpoints.some((endpoint) =>
          isHealthyEndpoint(endpoint, options) && isExplicitlyFreeEndpoint(endpoint),
        );
      } catch {
        return false;
      }
    }));

    return candidates.filter((_, index) => checks[index]);
  }

  async createChatCompletion(input: ChatCompletionInput): Promise<ChatCompletionResult> {
    this.requireApiKey();
    const payload = await this.request("/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: input.model,
        messages: input.messages,
        max_tokens: input.maxTokens ?? 1200,
        stream: false,
        ...(input.reasoningEffort
          ? { reasoning: { effort: input.reasoningEffort, exclude: true } }
          : {}),
        ...(input.responseFormat
          ? { response_format: { type: input.responseFormat } }
          : {}),
      }),
    });

    if (isRecord(payload) && "error" in payload) {
      throw new OpenRouterError({
        message: providerMessage(payload, "OpenRouter reported a completion error."),
        status: 502,
        code: "provider_completion_error",
      });
    }

    if (!isRecord(payload) || !Array.isArray(payload.choices) || payload.choices.length === 0) {
      throw new OpenRouterError({
        message: "OpenRouter returned an invalid chat completion.",
        status: 502,
        code: "invalid_completion",
      });
    }

    const choice = payload.choices[0];
    if (isRecord(choice) && "error" in choice) {
      throw new OpenRouterError({
        message: providerMessage({ error: choice.error }, "OpenRouter returned a choice-level error."),
        status: 502,
        code: "provider_choice_error",
      });
    }
    if (!isRecord(choice) || !isRecord(choice.message)) {
      throw new OpenRouterError({
        message: "OpenRouter returned an invalid chat message.",
        status: 502,
        code: "invalid_completion_message",
      });
    }

    const rawContent = choice.message.content;
    const content = typeof rawContent === "string"
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent.flatMap((part) =>
            isRecord(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : [],
          ).join("\n")
        : "";

    if (!content.trim()) {
      const reasoningPresent = (typeof choice.message.reasoning === "string" && choice.message.reasoning.length > 0)
        || (Array.isArray(choice.message.reasoning_details) && choice.message.reasoning_details.length > 0);
      throw new OpenRouterError({
        message: "OpenRouter returned no user-facing text content.",
        status: 502,
        code: typeof choice.message.refusal === "string" ? "model_refusal"
          : Array.isArray(choice.message.tool_calls) && choice.message.tool_calls.length > 0 ? "tool_call_without_text"
          : reasoningPresent ? "reasoning_without_text"
          : choice.finish_reason === "length" ? "completion_truncated"
          : "empty_completion",
      });
    }

    return {
      id: typeof payload.id === "string" ? payload.id : undefined,
      model: typeof payload.model === "string" ? payload.model : input.model,
      content,
      usage: payload.usage,
      finishReason: typeof choice.finish_reason === "string" ? choice.finish_reason : undefined,
    };
  }

  /**
   * Try only the explicitly supplied models. Retries are opt-in and limited to
   * HTTP rate-limit/server errors; network failures are not retried because the
   * provider may have completed and billed a request before the connection failed.
   */
  async createChatCompletionWithFallback(
    input: ChatCompletionInput,
    options: FallbackCompletionOptions = {},
  ): Promise<ChatCompletionResult> {
    const models = [...new Set([input.model, ...(options.fallbackModels ?? [])])];
    const maxAttempts = Math.max(1, Math.min(5, Math.floor(options.maxAttemptsPerModel ?? 1)));
    const retryDelayMs = Math.max(0, Math.min(10_000, options.retryDelayMs ?? 250));
    const retryableStatuses = new Set([429, 500, 502, 503, 504]);
    const failures: string[] = [];

    for (const model of models) {
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          return await this.createChatCompletion({ ...input, model });
        } catch (error) {
          if (!(error instanceof OpenRouterError)) throw error;
          failures.push(`${model} (attempt ${attempt}): ${error.code}`);
          // Do not retry or switch models after an ambiguous network failure:
          // the provider may already have completed and billed the request.
          if (error.status === 0) throw error;
          const isRetryable = retryableStatuses.has(error.status);
          const isTerminal = [400, 401, 402, 403, 404].includes(error.status);
          if (isTerminal) throw error;
          if (isRetryable && attempt < maxAttempts) {
            if (retryDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
            continue;
          }
          break;
        }
      }
    }

    throw new OpenRouterError({
      message: `All configured OpenRouter models failed: ${failures.join("; ")}`,
      status: 503,
      code: "all_models_failed",
    });
  }
}
