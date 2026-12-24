import type { LanguageModel } from "ai";
import type { EnvLike } from "./pricing.ts";
import {
  isAllowedApiKeyEnv,
  isAllowedCustomBaseUrl,
} from "./providers.ts";
import type { ModelInfo, ProviderConfig } from "./types.ts";

interface OpenAIChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

type UnifiedFinishReason =
  | "stop"
  | "length"
  | "content-filter"
  | "tool-calls"
  | "error"
  | "interrupted"
  | "other";

interface TokenUsage {
  promptTokens: number | undefined;
  completionTokens: number | undefined;
}

function mapFinishReason(raw: unknown): UnifiedFinishReason {
  if (typeof raw !== "string") return "stop";
  switch (raw) {
    case "stop":
      return "stop";
    case "length":
      return "length";
    case "content_filter":
      return "content-filter";
    case "tool_calls":
    case "function_call":
      return "tool-calls";
    case "error":
      return "error";
    default:
      return "other";
  }
}

function buildUsage(usage: TokenUsage) {
  return {
    inputTokens: {
      total: usage.promptTokens,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: usage.completionTokens,
      text: usage.completionTokens,
      reasoning: undefined,
    },
  };
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const part of content) {
    if (
      part &&
      typeof part === "object" &&
      (part as { type?: unknown }).type === "text" &&
      typeof (part as { text?: unknown }).text === "string"
    ) {
      parts.push((part as { text: string }).text);
    }
  }
  return parts.join("\n");
}

function convertPrompt(prompt: unknown): OpenAIChatMessage[] {
  if (!Array.isArray(prompt)) return [];
  const messages: OpenAIChatMessage[] = [];
  for (const rawMessage of prompt) {
    if (!rawMessage || typeof rawMessage !== "object") continue;
    const message = rawMessage as { role?: unknown; content?: unknown };
    if (message.role === "system" && typeof message.content === "string") {
      messages.push({ role: "system", content: message.content });
      continue;
    }
    if (message.role === "user" || message.role === "assistant") {
      messages.push({
        role: message.role,
        content: extractTextContent(message.content),
      });
      continue;
    }
    if (message.role === "tool") {
      messages.push({
        role: "user",
        content: extractTextContent(message.content),
      });
    }
  }
  return messages;
}

function parseUsageField(record: Record<string, unknown>): TokenUsage {
  const usage =
    record.usage && typeof record.usage === "object"
      ? (record.usage as Record<string, unknown>)
      : null;
  const prompt =
    usage && typeof usage.prompt_tokens === "number" && usage.prompt_tokens >= 0
      ? usage.prompt_tokens
      : undefined;
  const completion =
    usage &&
    typeof usage.completion_tokens === "number" &&
    usage.completion_tokens >= 0
      ? usage.completion_tokens
      : undefined;
  return { promptTokens: prompt, completionTokens: completion };
}

/**
 * Minimaler OpenAI-kompatibler Language-Model-Adapter (AI SDK Spec v4) für
 * kostenfreie Provider wie APInex/OpenRouter. Secrets werden ausschließlich
 * serverseitig aus der zulässigen Env-Variable gelesen und nie geloggt.
 */
export function createOpenAICompatibleChatModel(options: {
  provider: ProviderConfig;
  model: ModelInfo;
  env?: EnvLike;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}): LanguageModel {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const { provider, model } = options;

  if (!provider.isCustom && !isAllowedApiKeyEnv(provider.apiKeyEnv)) {
    throw new Error("Provider verwendet einen nicht zulässigen Schlüsselnamen.");
  }
  if (!/^https:\/\//.test(provider.baseUrl)) {
    throw new Error("Provider-URL ist ungültig.");
  }
  if (!isAllowedCustomBaseUrl(provider.baseUrl)) {
    throw new Error("Provider-URL ist nicht zulässig.");
  }
  const apiKey = provider.isCustom ? options.apiKey : env[provider.apiKeyEnv];
  if (provider.requiresKey && !apiKey) {
    throw new Error("Provider ist nicht konfiguriert.");
  }

  const endpoint = `${provider.baseUrl.replace(/\/$/, "")}/chat/completions`;

  function buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    return headers;
  }

  function buildBody(
    callOptions: Record<string, unknown>,
    stream: boolean
  ): Record<string, unknown> {
    const maxOutputTokens =
      typeof callOptions.maxOutputTokens === "number"
        ? Math.min(Math.max(callOptions.maxOutputTokens, 1), 8192)
        : 1024;
    const temperature =
      typeof callOptions.temperature === "number"
        ? callOptions.temperature
        : 0.2;
    return {
      model: model.modelId,
      messages: convertPrompt(callOptions.prompt),
      max_tokens: maxOutputTokens,
      temperature,
      stream,
    };
  }

  const chatModel = {
    specificationVersion: "v4" as const,
    provider: provider.key,
    modelId: model.modelId,
    supportedUrls: {},

    async doGenerate(callOptions: Record<string, unknown>) {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { ...buildHeaders(), Accept: "application/json" },
        body: JSON.stringify(buildBody(callOptions, false)),
        signal:
          (callOptions.abortSignal as AbortSignal | undefined) ??
          AbortSignal.timeout(30000),
      });

      if (!response.ok) {
        throw new Error(`Chat-Provider antwortete mit Status ${response.status}.`);
      }

      const payload = (await response.json()) as Record<string, unknown>;
      const choices = Array.isArray(payload.choices) ? payload.choices : [];
      const first = choices[0] as
        | { message?: { content?: unknown }; finish_reason?: unknown }
        | undefined;
      const text = extractTextContent(first?.message?.content);
      const usage = parseUsageField(payload);
      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key] = value;
      });

      return {
        content: [{ type: "text" as const, text }],
        finishReason: {
          unified: mapFinishReason(first?.finish_reason),
          raw:
            typeof first?.finish_reason === "string"
              ? first.finish_reason
              : undefined,
        },
        usage: buildUsage(usage),
        warnings: [],
        response: {
          headers,
          modelId: typeof payload.model === "string" ? payload.model : model.modelId,
        },
      };
    },

    async doStream(callOptions: Record<string, unknown>) {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: buildHeaders(),
        body: JSON.stringify(buildBody(callOptions, true)),
        signal:
          (callOptions.abortSignal as AbortSignal | undefined) ??
          AbortSignal.timeout(30000),
      });

      if (!response.ok) {
        throw new Error(`Chat-Provider antwortete mit Status ${response.status}.`);
      }
      if (!response.body) {
        throw new Error("Chat-Provider lieferte keinen Stream.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const textId = "text-0";

      const stream = new ReadableStream({
        async start(controller) {
          let buffer = "";
          let textStarted = false;
          let finished = false;
          let sawDone = false;
          let finishRaw: string | undefined;
          let usage: TokenUsage = { promptTokens: undefined, completionTokens: undefined };

          const enqueue = (part: Record<string, unknown>) => {
            controller.enqueue(part);
          };

          const closeText = () => {
            if (textStarted) {
              enqueue({ type: "text-end", id: textId });
              textStarted = false;
            }
          };

          const finalize = () => {
            if (finished) return;
            finished = true;
            closeText();
            enqueue({
              type: "finish",
              usage: buildUsage(usage),
              finishReason: {
                unified:
                  finishRaw !== undefined
                    ? mapFinishReason(finishRaw)
                    : sawDone
                      ? "stop"
                      : "interrupted",
                raw: finishRaw,
              },
            });
          };

          const handleData = (data: string) => {
            if (data === "[DONE]") {
              sawDone = true;
              return;
            }
            let chunk: Record<string, unknown>;
            try {
              const parsed: unknown = JSON.parse(data);
              if (!parsed || typeof parsed !== "object") return;
              chunk = parsed as Record<string, unknown>;
            } catch {
              return;
            }
            const chunkUsage = parseUsageField(chunk);
            if (chunkUsage.promptTokens !== undefined) {
              usage = { ...usage, promptTokens: chunkUsage.promptTokens };
            }
            if (chunkUsage.completionTokens !== undefined) {
              usage = { ...usage, completionTokens: chunkUsage.completionTokens };
            }
            const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
            const choice = choices[0] as
              | {
                  delta?: { content?: unknown };
                  finish_reason?: unknown;
                }
              | undefined;
            if (!choice) return;
            if (typeof choice.finish_reason === "string") {
              finishRaw = choice.finish_reason;
            }
            const content = choice.delta?.content;
            if (typeof content === "string" && content.length > 0) {
              if (!textStarted) {
                enqueue({ type: "text-start", id: textId });
                textStarted = true;
              }
              enqueue({ type: "text-delta", id: textId, delta: content });
            }
          };

          try {
            enqueue({ type: "stream-start", warnings: [] });
            enqueue({
              type: "response-metadata",
              timestamp: new Date(),
              modelId: model.modelId,
            });

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split(/\r?\n/);
              buffer = lines.pop() ?? "";
              for (const rawLine of lines) {
                const line = rawLine.trim();
                if (!line.startsWith("data:")) continue;
                handleData(line.slice(5).trim());
              }
            }
            if (buffer.trim().startsWith("data:")) {
              handleData(buffer.trim().slice(5).trim());
            }
            finalize();
            controller.close();
          } catch {
            try {
              finalize();
            } catch {
              // Stream bereits geschlossen.
            }
            controller.error(
              new Error("Die Antwort des Chat-Providers wurde unterbrochen.")
            );
          } finally {
            try {
              reader.releaseLock();
            } catch {
              // Reader bereits freigegeben.
            }
          }
        },
        cancel() {
          reader.cancel().catch(() => {});
        },
      });

      return {
        stream,
        request: { url: endpoint, body: { model: model.modelId } },
        response: { headers: {} },
      };
    },
  };

  return chatModel as unknown as LanguageModel;
}
