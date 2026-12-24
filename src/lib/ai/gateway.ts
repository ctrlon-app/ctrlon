import type { CostMode } from "../missions/types.ts";
import {
  calculateCostEur,
  isFreeModel,
  resolveEffectiveCostMode,
  type EnvLike,
} from "./pricing.ts";
import { isAllowedApiKeyEnv } from "./providers.ts";
import { validateResolvedProviderHost } from "./egress.ts";
import type { ModelCallResult, ModelInfo, ProviderConfig } from "./types.ts";

export interface GatewayRequest {
  provider: ProviderConfig;
  model: ModelInfo;
  system: string;
  userPrompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  costMode: CostMode;
  hasExplicitApproval?: boolean;
  fetchImpl?: typeof fetch;
  env?: EnvLike;
  apiKey?: string;
}

function extractContent(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = choices[0] as { message?: { content?: unknown } };
  const content = first?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (part && typeof part === "object" && "text" in part) {
          const text = (part as { text?: unknown }).text;
          return typeof text === "string" ? text : "";
        }
        return "";
      })
      .join("");
    return joined.length > 0 ? joined : null;
  }
  return null;
}

function extractUsage(payload: unknown): { inputTokens: number; outputTokens: number } {
  if (!payload || typeof payload !== "object") {
    return { inputTokens: 0, outputTokens: 0 };
  }
  const usage = (payload as { usage?: unknown }).usage;
  if (!usage || typeof usage !== "object") {
    return { inputTokens: 0, outputTokens: 0 };
  }
  const record = usage as Record<string, unknown>;
  const input = record.prompt_tokens ?? record.input_tokens;
  const output = record.completion_tokens ?? record.output_tokens;
  return {
    inputTokens: typeof input === "number" && input > 0 ? input : 0,
    outputTokens: typeof output === "number" && output > 0 ? output : 0,
  };
}

/**
 * Führt einen echten Modellaufruf über einen OpenAI-kompatiblen Provider aus.
 * Kosten- und Freigaberegeln werden vor dem Aufruf hart durchgesetzt.
 */
export async function callModel(request: GatewayRequest): Promise<ModelCallResult> {
  const startedAt = Date.now();
  const env = request.env ?? process.env;
  const fetchImpl = request.fetchImpl ?? fetch;

  // Kosten- und Freigabegrenzen müssen vor Provider-/Key-Prüfungen greifen.
  // So bleibt ein kostenpflichtiger Aufruf auch bei fehlender Provider-Konfiguration
  // eindeutig gesperrt und erreicht niemals den Netzwerkpfad.
  const free = isFreeModel(request.model);
  const paid = !free || request.model.billingMode === "paid";
  if (paid) {
    const effectiveCostMode = resolveEffectiveCostMode(request.costMode, env);
    if (effectiveCostMode === "free_only") {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        errorCode: "blocked",
        error: "Kostenpflichtige Modellaufrufe sind im Modus free_only gesperrt.",
      };
    }
    if (effectiveCostMode === "byok_only" && request.model.billingMode !== "byok") {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        errorCode: "blocked",
        error: "Kostenpflichtiges Fremdmodell ist im Modus byok_only gesperrt.",
      };
    }
    if (!request.hasExplicitApproval) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        errorCode: "approval_required",
        error: "Kostenpflichtiger Modellaufruf benötigt eine ausdrückliche Freigabe.",
      };
    }
  }

  if (request.provider.requiresKey && !request.provider.isCustom && !isAllowedApiKeyEnv(request.provider.apiKeyEnv)) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: "not_configured",
      error: `Provider "${request.provider.displayName}" verwendet einen nicht zulässigen Schlüsselnamen.`,
    };
  }

  if (!/^https:\/\//.test(request.provider.baseUrl)) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: "provider_error",
      error: "Die Provider-URL ist ungültig.",
    };
  }

  // DNS-Rebinding-/SSRF-Schutz für nutzerspezifische Provider-URLs:
  // löst den Host auf und blockiert private/reservierte Ziele vor dem Aufruf.
  // Bei injiziertem fetchImpl (Tests) wird die Auflösung übersprungen.
  if (request.provider.isCustom && !request.fetchImpl) {
    const egress = await validateResolvedProviderHost(request.provider.baseUrl);
    if (!egress.ok) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        errorCode: "blocked",
        error: egress.error,
      };
    }
  }

  const apiKey = request.provider.isCustom
    ? request.apiKey
    : request.provider.requiresKey
      ? env[request.provider.apiKeyEnv]
      : undefined;
  if (request.provider.requiresKey && !apiKey) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: "not_configured",
      error: `Provider "${request.provider.displayName}" ist nicht verbunden.`,
    };
  }

  if (!request.model.isAvailable) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: "not_configured",
      error: `Modell "${request.model.displayName}" ist nicht verfügbar.`,
    };
  }


  const maxOutputTokens = Math.min(Math.max(request.maxOutputTokens ?? 1024, 1), 8192);

  const MAX_SYSTEM_CHARS = 20000;
  const MAX_USER_PROMPT_CHARS = 120000;
  if (request.system.length > MAX_SYSTEM_CHARS) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: "input_too_large",
      error: "Die Systemanweisung überschreitet die zulässige Länge.",
    };
  }
  if (request.userPrompt.length > MAX_USER_PROMPT_CHARS) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: "input_too_large",
      error: "Die Anfrage überschreitet die zulässige Länge.",
    };
  }

  const url = `${request.provider.baseUrl.replace(/\/$/, "")}/chat/completions`;
  const body = {
    model: request.model.modelId,
    messages: [
      { role: "system", content: request.system },
      { role: "user", content: request.userPrompt },
    ],
    max_tokens: maxOutputTokens,
    temperature: request.temperature ?? 0.2,
    stream: false,
  };

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(request.timeoutMs ?? 30000),
      ...(request.provider.isCustom ? { redirect: "error" as const } : {}),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        errorCode: "timeout",
        error: "Der Modellaufruf hat das Zeitlimit überschritten.",
      };
    }
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: "provider_error",
      error: "Der Modell-Provider ist nicht erreichbar.",
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: "provider_error",
      error: `Der Modell-Provider antwortete mit Status ${response.status}.`,
    };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: "invalid_response",
      error: "Die Provider-Antwort konnte nicht gelesen werden.",
    };
  }

  const text = extractContent(payload);
  if (!text) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: "invalid_response",
      error: "Der Provider lieferte keine verwertbare Antwort.",
    };
  }

  const usage = extractUsage(payload);
  const costEur = calculateCostEur(request.model, usage.inputTokens, usage.outputTokens);

  return {
    ok: true,
    text,
    usage,
    costEur,
    latencyMs: Date.now() - startedAt,
  };
}
