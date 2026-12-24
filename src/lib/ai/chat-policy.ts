import {
  getCostMode,
  isFreeModel,
  isPaidFallbackAllowed,
  type EnvLike,
  type SafeCostMode,
} from "./pricing.ts";
import { getProviderForModel } from "./providers.ts";
import type { ModelInfo, ProviderConfig } from "./types.ts";

export interface ChatModelSelectionInput {
  env?: EnvLike;
  providers: ProviderConfig[];
  catalog: ModelInfo[];
  requireEuOrZeroRetention?: boolean;
  /** Überschreibbar für Tests; Default kommt aus der Umgebung. */
  costMode?: SafeCostMode;
}

export type ChatModelSelection =
  | {
      ok: true;
      provider: ProviderConfig;
      model: ModelInfo;
      costMode: SafeCostMode;
      /** Gesetzt, wenn das konfigurierte Chat-Modell nicht erlaubt war. */
      configuredModelRejected: string | null;
    }
  | {
      ok: false;
      status: number;
      code: "no_free_model" | "privacy_blocked";
      error: string;
    };

function normalizeSlug(value: string): string {
  return value.trim().toLowerCase();
}

function matchesConfiguredModel(model: ModelInfo, configured: string): boolean {
  const needle = normalizeSlug(configured);
  if (!needle) return false;
  return (
    normalizeSlug(model.slug) === needle ||
    normalizeSlug(model.modelId) === needle ||
    normalizeSlug(`${model.provider}/${model.modelId}`) === needle
  );
}

/**
 * Wählt das Chat-Modell ausschließlich serverseitig nach den verbindlichen
 * Kostenregeln aus. Client-Parameter werden nicht akzeptiert.
 *
 * Regeln (identisch zum AI Core):
 * - `free_only`: nur kostenfreie Modelle.
 * - `byok_only`: keine kostenpflichtigen Fremdmodelle.
 * - Kostenpflichtige Modelle benötigen eine ausdrückliche Freigabe. Im Chat
 *   gibt es keinen Freigabe-Dialog; daher werden kostenpflichtige Modelle im
 *   Chat nie ohne explizite Server-Konfiguration verwendet.
 * - `CTRLON_ALLOW_PAID_FALLBACK` wird nur als zusätzliche Sperre interpretiert:
 *   Selbst wenn `true`, wird nie still auf ein kostenpflichtiges Modell
 *   zurückgefallen (kein Paid-Fallback ohne Freigabe).
 * - Aktive EU-/Zero-Retention-Policy: nur Provider mit passendem Privacy-Tier.
 */
export function selectChatModel(input: ChatModelSelectionInput): ChatModelSelection {
  const env = input.env ?? process.env;
  const costMode = input.costMode ?? getCostMode(env);
  // Bewusst gelesen, um den Schalter explizit zu berücksichtigen. Ein `true`
  // erlaubt niemals einen kostenpflichtigen Aufruf ohne Freigabe.
  const allowPaidFallback = isPaidFallbackAllowed(env);
  void allowPaidFallback;

  const requirePrivate = input.requireEuOrZeroRetention === true;

  const connectedCandidates = input.catalog.filter((model) => {
    if (!model.isAvailable) return false;
    const provider = getProviderForModel(input.providers, model);
    return Boolean(provider && provider.isConnected);
  });

  const isModelEligible = (model: ModelInfo): boolean => {
    if (requirePrivate && model.privacyTier === "standard") return false;
    const free = isFreeModel(model) && model.billingMode !== "paid";
    if (free) return true;
    // Kostenpflichtig: im Chat gibt es keinen Freigabe-Dialog.
    if (costMode === "free_only") return false;
    if (costMode === "byok_only") {
      // BYOK-Modelle mit eigenem Key wären zulässig, sofern sie nicht als
      // kostenpflichtig markiert sind. Kostenpflichtige BYOK-Modelle bräuchten
      // eine ausdrückliche Freigabe, die der Chat nicht einholt.
      return false;
    }
    // user_approved_paid: ohne explizite Freigabe ebenfalls gesperrt.
    return false;
  };

  const configuredRaw = (env.CTRLON_CHAT_MODEL ?? "").trim();
  let configuredModelRejected: string | null = null;

  if (configuredRaw.length > 0) {
    const configured = connectedCandidates.find((model) =>
      matchesConfiguredModel(model, configuredRaw)
    );
    if (configured && isModelEligible(configured)) {
      const provider = getProviderForModel(input.providers, configured);
      if (provider) {
        return {
          ok: true,
          provider,
          model: configured,
          costMode,
          configuredModelRejected: null,
        };
      }
    }
    if (configured) {
      const free = isFreeModel(configured) && configured.billingMode !== "paid";
      configuredModelRejected = free
        ? `Das konfigurierte Chat-Modell "${configured.displayName}" erfüllt die aktive Datenschutz-Anforderung nicht.`
        : `Das konfigurierte Chat-Modell "${configured.displayName}" ist kostenpflichtig und ohne ausdrückliche Freigabe nicht erlaubt.`;
    }
  }

  const freeCandidates = connectedCandidates
    .filter((model) => isFreeModel(model) && model.billingMode !== "paid")
    .filter((model) => !requirePrivate || model.privacyTier !== "standard")
    .sort((a, b) => {
      if (b.qualityScore !== a.qualityScore) return b.qualityScore - a.qualityScore;
      const aCtx = a.contextLength ?? 0;
      const bCtx = b.contextLength ?? 0;
      if (bCtx !== aCtx) return bCtx - aCtx;
      return a.slug.localeCompare(b.slug);
    });

  const selected = freeCandidates[0];
  if (selected) {
    const provider = getProviderForModel(input.providers, selected);
    if (provider) {
      return {
        ok: true,
        provider,
        model: selected,
        costMode,
        configuredModelRejected,
      };
    }
  }

  if (requirePrivate) {
    return {
      ok: false,
      status: 503,
      code: "privacy_blocked",
      error: configuredModelRejected
        ? `${configuredModelRejected} Es ist kein geeignetes kostenfreies Chat-Modell mit EU-/Zero-Retention-Eignung verbunden.`
        : "Kein kostenfreies Chat-Modell erfüllt die aktive Datenschutz-Anforderung (EU/Zero-Retention).",
    };
  }

  const baseMessage =
    costMode === "free_only"
      ? "Im Modus free_only ist kein kostenfreies Chat-Modell verbunden. Verbinde einen kostenfreien Provider (z. B. APInex) oder ändere den Kostenmodus bewusst."
      : "Es ist kein zulässiges Chat-Modell verbunden. Kostenpflichtige Modelle werden im Chat nicht ohne ausdrückliche Freigabe verwendet.";

  return {
    ok: false,
    status: 503,
    code: "no_free_model",
    error: configuredModelRejected
      ? `${configuredModelRejected} ${baseMessage}`
      : baseMessage,
  };
}
