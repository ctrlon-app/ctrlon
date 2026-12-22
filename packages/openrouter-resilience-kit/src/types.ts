export type OpenRouterModel = {
  id: string;
  name: string;
  description?: string;
  context_length?: number;
  pricing?: {
    prompt?: string;
    completion?: string;
  };
  architecture?: {
    modality?: string;
    input_modalities?: string[];
    output_modalities?: string[];
  };
  supported_parameters?: string[];
};

export type OpenRouterEndpoint = {
  name?: string;
  status?: number;
  uptime_last_30m?: number | null;
  pricing?: {
    prompt?: string;
    completion?: string;
  };
};

export type OpenRouterKeyUsage = {
  isFreeTier?: boolean;
  freeModelDailyRequests?: {
    used: number;
    limit: number;
    remaining: number;
  };
  limit?: number | null;
  limitRemaining?: number | null;
  limitReset?: string | null;
};

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type ChatCompletionInput = {
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
  reasoningEffort?: "low" | "medium" | "high";
  responseFormat?: "json_object";
};

export type ChatCompletionResult = {
  id?: string;
  model: string;
  content: string;
  usage?: unknown;
  finishReason?: string;
};

export type OpenRouterClientOptions = {
  apiKey?: string;
  baseUrl?: string;
  referer?: string;
  appName?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

export type FreeModelFilterOptions = {
  minimumUptime?: number;
  requireHealthyEndpoint?: boolean;
};

export type FallbackCompletionOptions = {
  /** Explicitly ordered fallback model IDs. No fallback is attempted unless provided. */
  fallbackModels?: string[];
  /** Attempts per model, including the first attempt. Defaults to 1. */
  maxAttemptsPerModel?: number;
  /** Delay between retryable attempts. Defaults to 250 ms. */
  retryDelayMs?: number;
};
