import type {
  BillingMode,
  CustomProviderRow,
  ModelInfo,
  PrivacyTier,
  ProviderConfig,
} from "./types.ts";
import type { EnvLike } from "./pricing.ts";

/** APINEX is one independent OpenAI-compatible provider, never the global router.
 * Model IDs must be explicitly configured from APINEX's current model catalogue.
 * No synthetic or assumed model IDs are advertised.
 */


function normalizeTier(value: string | null | undefined): PrivacyTier {
  if (value === "eu_strict" || value === "zero_retention" || value === "standard") {
    return value;
  }
  return "standard";
}

function normalizeBilling(value: string | null | undefined, fallback: BillingMode): BillingMode {
  if (value === "free" || value === "byok" || value === "paid") return value;
  return fallback;
}

function parseModelList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

const BUILTIN_API_KEY_ENVS = new Set([
  "APINEX_API_KEY",
  "AI_GATEWAY_API_KEY",
  "OPENROUTER_API_KEY",
]);

const CUSTOM_API_KEY_ENV_PATTERN = /^CTRLON_BYOK_[A-Z0-9_]{1,72}$/;

/**
 * Erlaubt ausschließlich bekannte Provider-Env-Namen oder das reservierte
 * BYOK-Präfix. Verhindert, dass beliebige Server-Secrets (z. B.
 * SUPABASE_SERVICE_ROLE_KEY) als Provider-Key gelesen und an fremde URLs
 * gesendet werden.
 */
export function isAllowedApiKeyEnv(envName: string): boolean {
  if (BUILTIN_API_KEY_ENVS.has(envName)) return true;
  return CUSTOM_API_KEY_ENV_PATTERN.test(envName);
}

/**
 * Erlaubt für nutzerspezifische Provider nur öffentliche HTTPS-Ziele.
 * Blockiert lokale/private Hosts (SSRF-Schutz).
 */
export function isAllowedCustomBaseUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }
  if (host === "0.0.0.0" || host === "[::1]" || host === "::1" || host === "[::]") {
    return false;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^169\.254\./.test(host)) {
    return false;
  }
  if (/^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
    return false;
  }
  // CGNAT (100.64.0.0/10) und Benchmark-Netze (198.18.0.0/15)
  if (/^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(host) || /^198\.1[89]\./.test(host)) {
    return false;
  }
  if (
    host.startsWith("[fc") ||
    host.startsWith("[fd") ||
    host.startsWith("[fe80") ||
    host.startsWith("[::ffff:")
  ) {
    return false;
  }
  return true;
}

function makeModel(
  providerKey: string,
  modelId: string,
  displayName: string,
  options: {
    available: boolean;
    billingMode: BillingMode;
    privacyTier: PrivacyTier;
    costInputPer1mEur: number;
    costOutputPer1mEur: number;
    strengths?: string[];
    qualityScore?: number;
    contextLength?: number | null;
    avgLatencyMs?: number | null;
  }
): ModelInfo {
  return {
    provider: providerKey,
    slug: `${providerKey}/${modelId}`,
    modelId,
    displayName,
    contextLength: options.contextLength ?? null,
    costInputPer1mEur: options.costInputPer1mEur,
    costOutputPer1mEur: options.costOutputPer1mEur,
    privacyTier: options.privacyTier,
    isAvailable: options.available,
    billingMode: options.billingMode,
    strengths: options.strengths ?? [],
    qualityScore: options.qualityScore ?? 0.5,
    avgLatencyMs: options.avgLatencyMs ?? null,
  };
}

/**
 * Baut die Provider-Registry aus Umgebung + optionalen nutzerspezifischen
 * Provider-Verbindungen. Es werden ausschließlich Env-Namen geprüft, niemals
 * Secret-Werte gelesen oder ausgegeben.
 */
export function buildProviderRegistry(
  env: EnvLike = process.env,
  customRows: CustomProviderRow[] = []
): ProviderConfig[] {
  const providers: ProviderConfig[] = [];

  // 1) APInex (kostenfreie Modelle, OpenAI-kompatibel)
  const apinexConnected = Boolean(env.APINEX_API_KEY);
  const apinexModels = parseModelList(env.CTRLON_APINEX_MODELS);
  providers.push({
    key: "apinex",
    displayName: "APInex",
    kind: "openai-compatible",
    baseUrl: "https://api.apinex.bond/v1",
    apiKeyEnv: "APINEX_API_KEY",
    requiresKey: true,
    isConnected: apinexConnected,
    billingMode: "free",
    privacyTier: "standard",
    models: apinexModels.map((modelId) =>
      makeModel("apinex", modelId, modelId, {
        available: apinexConnected,
        billingMode: "free",
        privacyTier: "standard",
        costInputPer1mEur: 0,
        costOutputPer1mEur: 0,
        strengths: ["general", "text"],
        qualityScore: 0.5,
        contextLength: null,
      })
    ),
  });

  // 2) Vercel AI Gateway (kostenpflichtig; nur mit Freigabe/BYOK)
  const gatewayConnected = Boolean(env.AI_GATEWAY_API_KEY);
  const gatewayModelId = env.CTRLON_CHAT_MODEL ?? "openai/gpt-4o-mini";
  providers.push({
    key: "ai_gateway",
    displayName: "Vercel AI Gateway",
    kind: "ai-gateway",
    baseUrl: "https://ai-gateway.vercel.sh/v1",
    apiKeyEnv: "AI_GATEWAY_API_KEY",
    requiresKey: true,
    isConnected: gatewayConnected,
    billingMode: "paid",
    privacyTier: "standard",
    models: [
      makeModel("ai_gateway", gatewayModelId, gatewayModelId, {
        available: gatewayConnected,
        billingMode: "paid",
        privacyTier: "standard",
        costInputPer1mEur: 0.15,
        costOutputPer1mEur: 0.6,
        strengths: ["general", "text"],
        qualityScore: 0.8,
        contextLength: 128000,
      }),
    ],
  });

  // 3) OpenRouter (kostenfreie Modelle explizit per Env konfigurierbar)
  const openrouterConnected = Boolean(env.OPENROUTER_API_KEY);
  const openrouterModels = parseModelList(env.CTRLON_OPENROUTER_MODELS);
  const openrouterDefaults =
    openrouterModels.length > 0
      ? openrouterModels
      : ["deepseek/deepseek-r1:free", "meta-llama/llama-3.3-70b-instruct:free"];
  providers.push({
    key: "openrouter",
    displayName: "OpenRouter",
    kind: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKeyEnv: "OPENROUTER_API_KEY",
    requiresKey: true,
    isConnected: openrouterConnected,
    billingMode: "free",
    privacyTier: "standard",
    models: openrouterDefaults.map((modelId) =>
      makeModel("openrouter", modelId, modelId, {
        available: openrouterConnected,
        billingMode: "free",
        privacyTier: "standard",
        costInputPer1mEur: 0,
        costOutputPer1mEur: 0,
        strengths: ["general", "text", "research"],
        qualityScore: 0.7,
        contextLength: 64000,
      })
    ),
  });

  // 4) Nutzerspezifische Provider (BYOK: nur Env-Name, kein Secret in DB)
  for (const row of customRows) {
    if (!row.is_enabled) continue;
    const key = row.provider_key;
    if (!key || providers.some((provider) => provider.key === key)) continue;
    // Vault-Verbindungen benötigen keinen Env-Namen. Legacy-Env-Verbindungen
    // bleiben nur mit dem reservierten CTRLON_BYOK_-Präfix zulässig.
    if (!row.secret_id && (!row.api_key_env || !isAllowedApiKeyEnv(row.api_key_env))) continue;
    if (!isAllowedCustomBaseUrl(row.base_url)) continue;
    const connected = Boolean(row.secret_id) || Boolean(row.api_key_env && env[row.api_key_env]);
    const billing = normalizeBilling(row.billing_mode, "byok");
    const privacyTier = normalizeTier(row.privacy_tier);
    const modelIds = (row.models ?? []).map((model) => model.trim()).filter(Boolean);
    providers.push({
      key,
      displayName: row.display_name,
      kind: "openai-compatible",
      baseUrl: row.base_url,
      apiKeyEnv: row.api_key_env ?? "",
      requiresKey: true,
      isConnected: connected,
      billingMode: billing,
      privacyTier,
      isCustom: true,
      models: modelIds.map((modelId) =>
        makeModel(key, modelId, modelId, {
          available: connected,
          billingMode: billing,
          privacyTier,
          costInputPer1mEur: 0,
          costOutputPer1mEur: 0,
          strengths: ["general"],
          qualityScore: 0.65,
        })
      ),
    });
  }

  // FreeLLM-Provider integrieren (Feature-Schalter über FREEllm_API_KEY)
  const freellmProviders = integrateFreeLlmProviders(env, customRows);
  if (freellmProviders.length > 0) {
    providers.push(...freellmProviders);
  }

  return providers;
}

export function getProviderForModel(
  providers: ProviderConfig[],
  model: ModelInfo
): ProviderConfig | null {
  return providers.find((provider) => provider.key === model.provider) ?? null;
}

export function getConnectedProviderCount(providers: ProviderConfig[]): number {
  return providers.filter((provider) => provider.isConnected).length;
}

/**
 * Integriert FreeLLM-Provider in die Provider-Registry.
 * Wird aufgerufen innerhalb von buildProviderRegistry.
 * FREEllm_API_KEY dient als Feature-Schalter für die Anzeige im UI,
 * nicht als Provider-Authentifizierung (FreeLLM ist Katalog/Discovery).
 */
export function integrateFreeLlmProviders(
  env: { [key: string]: string | undefined } = {},
  customRows: CustomProviderRow[] = []
): ProviderConfig[] {
  // FREEllm_API_KEY als Feature-Schalter: Wenn gesetzt, werden FreeLLM-Modelle
  // in der Provider-Registry als kostenlose Optionen verfügbar gemacht.
  // Eine tatsächliche Authentifizierung am FreeLLM-Inferenz-Endpoint findet nicht statt -
  // FreeLLM ist eine Katalog- und Discovery-Quelle. Der Katalog wird asynchron
  // in loadUserAIContext geladen; hier geben wir einen Minimal-Provider zurück.
  const freellmEnabled = env.FREEllm_API_KEY !== undefined && env.FREEllm_API_KEY !== "";

  if (!freellmEnabled) {
    return [];
  }

  // Minimaler FreeLLM-Provider-Config (kostenlose Modelle).
  // Die eigentliche Katalog-Integration erfolgt asynchron in loadUserAIContext.
  const freellmProvider: ProviderConfig = {
    key: "freellm",
    displayName: "FreeLLM",
    kind: "openai-compatible",
    baseUrl: "https://api.freellm.example/v1", // Platzhalter-Endpoint
    apiKeyEnv: "FREEllm_API_KEY",
    requiresKey: false, // Keine echte Authentifizierung - FreeLLM ist kostenloser Katalog
    isConnected: true, // Wird im UI-Handler geprüft
    billingMode: "free",
    privacyTier: "standard",
    isCustom: true,
    models: [], // Wird später durch loadUserAIContext befüllt
  };

  // Prüfen, ob Key schon existiert (überschreiben nicht erlaubt)
  const allProviders = buildProviderRegistry(env, customRows);
  const existingKeys = new Set(allProviders.map((p) => p.key));
  if (!existingKeys.has(freellmProvider.key)) {
    return [freellmProvider];
  }

  return [];
}
