import type {
  CapabilityRow,
  ModelInfo,
  PrivacyTier,
  ProviderConfig,
} from "./types.ts";

function normalizePrivacyTier(value: string): PrivacyTier {
  if (value === "eu_strict" || value === "zero_retention" || value === "standard") {
    return value;
  }
  return "standard";
}

function toNumber(value: number | string, fallback: number): number {
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
}

function parseSupports(value: unknown): {
  strengths: string[] | null;
  qualityScore: number | null;
  contextLength: number | null;
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { strengths: null, qualityScore: null, contextLength: null };
  }
  const record = value as Record<string, unknown>;
  const strengths = Array.isArray(record.strengths)
    ? record.strengths.filter((item): item is string => typeof item === "string")
    : null;
  const qualityScore =
    typeof record.qualityScore === "number" &&
    Number.isFinite(record.qualityScore) &&
    record.qualityScore >= 0 &&
    record.qualityScore <= 1
      ? record.qualityScore
      : null;
  const contextLength =
    typeof record.contextLength === "number" &&
    Number.isInteger(record.contextLength) &&
    record.contextLength > 0
      ? record.contextLength
      : null;
  return { strengths, qualityScore, contextLength };
}

export function flattenCatalog(providers: ProviderConfig[]): ModelInfo[] {
  return providers.flatMap((provider) => provider.models);
}

/**
 * Ergänzt den statischen Katalog um persistierte Capabilities aus der DB.
 * Statische Provider-Informationen (Verbindungsstatus) bleiben maßgeblich:
 * ein nicht verbundener Provider bleibt nicht verfügbar.
 */
export function mergeCatalogWithCapabilities(
  staticCatalog: ModelInfo[],
  capabilityRows: CapabilityRow[]
): ModelInfo[] {
  const bySlug = new Map<string, ModelInfo>();
  for (const model of staticCatalog) {
    bySlug.set(model.slug, { ...model });
  }

  for (const row of capabilityRows) {
    const existing = bySlug.get(row.slug);
    const supports = parseSupports(row.supports_json);
    const costInput = toNumber(row.cost_input_per_1m, existing?.costInputPer1mEur ?? 0);
    const costOutput = toNumber(row.cost_output_per_1m, existing?.costOutputPer1mEur ?? 0);
    const privacyTier = normalizePrivacyTier(row.privacy_tier);
    const isAvailable = existing ? existing.isAvailable && row.is_available : row.is_available;

    if (existing) {
      bySlug.set(row.slug, {
        ...existing,
        displayName: row.display_name || existing.displayName,
        costInputPer1mEur: costInput,
        costOutputPer1mEur: costOutput,
        privacyTier,
        contextLength: row.context_length ?? supports.contextLength ?? existing.contextLength,
        isAvailable,
        strengths: supports.strengths ?? existing.strengths,
        qualityScore: supports.qualityScore ?? existing.qualityScore,
        billingMode:
          costInput === 0 && costOutput === 0 && existing.billingMode === "paid"
            ? existing.billingMode
            : existing.billingMode,
      });
    } else {
      bySlug.set(row.slug, {
        provider: row.provider,
        slug: row.slug,
        modelId: row.slug.includes("/") ? row.slug.split("/").slice(1).join("/") : row.slug,
        displayName: row.display_name,
        contextLength: row.context_length ?? supports.contextLength ?? null,
        costInputPer1mEur: costInput,
        costOutputPer1mEur: costOutput,
        privacyTier,
        isAvailable,
        billingMode: costInput === 0 && costOutput === 0 ? "free" : "paid",
        strengths: supports.strengths ?? ["general"],
        qualityScore: supports.qualityScore ?? 0.6,
        avgLatencyMs: null,
      });
    }
  }

  return Array.from(bySlug.values());
}

export function getModelBySlug(
  catalog: ModelInfo[],
  slug: string | null | undefined
): ModelInfo | null {
  if (!slug) return null;
  return catalog.find((model) => model.slug === slug) ?? null;
}

export function getAvailableModels(catalog: ModelInfo[]): ModelInfo[] {
  return catalog.filter((model) => model.isAvailable);
}

/**
 * Löst einen gespeicherten Modell-Slug robust auf:
 * exakter Slug, reine Modell-ID oder Slug-Endung (z. B. "free/deepseek-v4.1-flash").
 */
export function resolveModelBySlug(
  catalog: ModelInfo[],
  slug: string | null | undefined
): ModelInfo | null {
  if (!slug) return null;
  const trimmed = slug.trim();
  if (trimmed.length === 0) return null;

  const available = catalog.filter((model) => model.isAvailable);
  return (
    available.find((model) => model.slug === trimmed) ??
    available.find((model) => model.modelId === trimmed) ??
    available.find((model) => model.slug.endsWith(`/${trimmed}`)) ??
    null
  );
}
