import type { ModelInfo } from "./types.ts";

/**
 * FreeLLM Katalog Integration
 * Basiert auf https://free-llm.com/catalog.json
 * Nur verifizierte Anbieter, nur wirklich kostenlose Modelle (free_tier === "truly_free")
 */

/**
 * Holt den FreeLLM-Katalog und gibt ModelInfo-Array zurück.
 * Gibt null zurück, wenn der Katalog nicht geladen werden kann.
 * 
 * @deprecated Use integrateFreeLlmProvidersInstead in providers.ts for server-side integration
 */
export async function fetchFreeLlmCatalog(): Promise<ModelInfo[] | null> {
  try {
    const response = await fetch('https://free-llm.com/catalog.json', {
      headers: { 'Accept': 'application/json' },
    });

    if (!response.ok) {
      console.warn("FreeLLM-Katalog konnte nicht geladen werden:", response.status);
      return null;
    }

    const data = await response.json() as {
      providers: Array<{
        free_tier: string;
        verified: boolean;
        models: Array<{
          id: string;
          name: string;
          context_tokens: number | null;
          kind: string;
        }>;
      }>;
    };

    // Nur verifizierte Anbieter mit truly_free Tier filtern
    const verifiedFreeProviders = data.providers.filter(
      (p: { free_tier: string; verified: boolean }) => p.free_tier === "truly_free" && p.verified === true
    );

    // Modelle explizit typed sammeln
    const allModels: ModelInfo[] = [];
    for (const provider of verifiedFreeProviders) {
      if (provider.models) {
        for (const model of provider.models) {
          allModels.push({
            provider: "freellm",
            slug: `freellm/${model.id}`,
            modelId: model.id,
            displayName: model.name,
            contextLength: model.context_tokens ?? null,
            costInputPer1mEur: 0,
            costOutputPer1mEur: 0,
            privacyTier: "standard",
            isAvailable: true,
            billingMode: "free",
            strengths: ["general", "text"],
            qualityScore: 0.7,
            avgLatencyMs: null,
          });
        }
      }
    }

    return allModels.length > 0 ? allModels : null;
  } catch (error) {
    console.error("Fehler beim Laden des FreeLLM-Katalogs:", error);
    return null;
  }
}

/**
 * Prüft, ob ein Modell ein wirklich kostenloses FreeLLM-Modell ist.
 */
export function isFreeLlmModel(model: ModelInfo): boolean {
  return model.provider === "freellm" && model.costInputPer1mEur === 0 && model.costOutputPer1mEur === 0 && model.billingMode === "free";
}

/**
 * Gibt den Kostenmodus für FreeLLM-Modelle zurück.
 */
export function getFreeLlmCostMode(): "free_only" {
  return "free_only";
}
