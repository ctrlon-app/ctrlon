import { getAuth } from "@/lib/server/core";
import { isAllowedCustomBaseUrl } from "@/lib/ai/providers";

const CATALOG_URL = "https://free-llm.com/catalog.json";
const CATALOG_TIMEOUT_MS = 8_000;

type FreeLLMModel = {
  id?: unknown;
  name?: unknown;
  key?: unknown;
  kind?: unknown;
  context_tokens?: unknown;
  vision?: unknown;
  url?: unknown;
  model_url?: unknown;
};

type FreeLLMProvider = {
  slug?: unknown;
  name?: unknown;
  free_tier?: unknown;
  verified?: unknown;
  openai_compatible?: unknown;
  openai_base_url?: unknown;
  base_url?: unknown;
  key_help_url?: unknown;
  url?: unknown;
  website?: unknown;
  docs_url?: unknown;
  signup_requirement?: unknown;
  rate_limit?: unknown;
  daily_limit?: unknown;
  models?: unknown;
};

function safeText(value: unknown, max = 500): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized.slice(0, max) : null;
}

function safeExternalUrl(value: unknown): string | null {
  const candidate = safeText(value, 500);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function safeModel(model: FreeLLMModel) {
  const id = safeText(model.key) ?? safeText(model.id);
  if (!id || !/^[a-zA-Z0-9._:/-]{1,160}$/.test(id)) return null;
  return {
    id,
    name: safeText(model.name, 160) ?? id,
    url: safeExternalUrl(model.url) ?? safeExternalUrl(model.model_url),
    context_tokens:
      typeof model.context_tokens === "number" &&
      Number.isInteger(model.context_tokens) &&
      model.context_tokens > 0
        ? model.context_tokens
        : null,
    vision: typeof model.vision === "boolean" ? model.vision : null,
  };
}

function safeProvider(provider: FreeLLMProvider) {
  const slug = safeText(provider.slug, 80);
  const name = safeText(provider.name, 120);
  const baseUrl = safeText(provider.openai_base_url) ?? safeText(provider.base_url);
  if (
    !slug ||
    !/^[a-z0-9][a-z0-9-]{0,79}$/.test(slug) ||
    !name ||
    !baseUrl ||
    provider.openai_compatible !== true ||
    provider.verified !== true ||
    provider.free_tier !== "truly_free" ||
    !isAllowedCustomBaseUrl(baseUrl)
  ) {
    return null;
  }

  const rawModels = Array.isArray(provider.models)
    ? (provider.models as FreeLLMModel[])
    : [];
  const models = rawModels
    .filter((model) => model && typeof model === "object" && model.kind === "chat")
    .map(safeModel)
    .filter((model): model is NonNullable<typeof model> => model !== null);
  if (models.length === 0) return null;

  return {
    slug,
    name,
    base_url: baseUrl.replace(/\/$/, ""),
    key_help_url: safeExternalUrl(provider.key_help_url),
    provider_page_url: safeExternalUrl(provider.url),
    website_url: safeExternalUrl(provider.website),
    api_docs_url: safeExternalUrl(provider.docs_url),
    signup_requirement: safeText(provider.signup_requirement, 100),
    rate_limit: safeText(provider.rate_limit, 300),
    daily_limit: safeText(provider.daily_limit, 300),
    verified: true,
    free_tier: "truly_free" as const,
    openai_compatible: true as const,
    models,
    requires_connection: true as const,
    connected: false as const,
  };
}

export async function GET() {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  try {
    const response = await fetch(CATALOG_URL, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
      next: { revalidate: 3600 },
    });
    if (!response.ok) {
      return Response.json(
        { error: "Free-LLM-Katalog ist derzeit nicht erreichbar." },
        { status: 503 }
      );
    }

    const payload: unknown = await response.json();
    if (
      !payload ||
      typeof payload !== "object" ||
      !Array.isArray((payload as { providers?: unknown }).providers)
    ) {
      return Response.json(
        { error: "Free-LLM-Katalog hat ein ungültiges Format." },
        { status: 502 }
      );
    }

    const record = payload as { generated_at?: unknown; providers: FreeLLMProvider[] };
    const providers = record.providers
      .filter((provider) => provider && typeof provider === "object")
      .map(safeProvider)
      .filter((provider): provider is NonNullable<typeof provider> => provider !== null)
      .sort((a, b) => a.name.localeCompare(b.name));

    return Response.json({
      source: "Free-LLM",
      source_url: "https://free-llm.com",
      generated_at: safeText(record.generated_at, 80),
      providers,
      provider_count: providers.length,
      note: "Katalogdaten sind Discovery-Metadaten. Ein Eintrag verbindet keinen Provider und garantiert keine unbegrenzte Kostenfreiheit.",
    });
  } catch {
    return Response.json(
      { error: "Free-LLM-Katalog konnte nicht geladen werden." },
      { status: 503 }
    );
  }
}
