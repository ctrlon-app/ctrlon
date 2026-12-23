import type { ModelInfo } from "./types.ts";

export type EnvLike = Record<string, string | undefined>;

export const COST_MODES = [
  "free_only",
  "byok_only",
  "user_approved_paid",
] as const;

export type SafeCostMode = (typeof COST_MODES)[number];

/**
 * Liest den verbindlichen Kostenmodus aus der Umgebung.
 * Ungültige oder fehlende Werte fallen sicher auf `free_only` zurück.
 */
export function getCostMode(env: EnvLike = process.env): SafeCostMode {
  const raw = env.CTRLON_COST_MODE;
  if (raw && (COST_MODES as readonly string[]).includes(raw)) {
    return raw as SafeCostMode;
  }
  return "free_only";
}

/**
 * Harter Schutz gegen stillen Fallback auf kostenpflichtige Anbieter.
 * Standard ist `false`; nur ein explizites `true` erlaubt Paid-Fallbacks.
 */
export function isPaidFallbackAllowed(env: EnvLike = process.env): boolean {
  return env.CTRLON_ALLOW_PAID_FALLBACK === "true";
}

const COST_MODE_RANK: Record<SafeCostMode, number> = {
  free_only: 0,
  byok_only: 1,
  user_approved_paid: 2,
};

function stricterCostMode(a: SafeCostMode, b: SafeCostMode): SafeCostMode {
  return COST_MODE_RANK[a] <= COST_MODE_RANK[b] ? a : b;
}

/**
 * Serverseitige Obergrenze für den Kostenmodus.
 *
 * `CTRLON_COST_MODE` ist verbindlich: Missionen, Pläne oder Request-Bodies
 * dürfen den Modus niemals weniger restriktiv setzen als die
 * Server-Konfiguration (z. B. `free_only` bleibt immer `free_only`).
 * Ungültige oder fehlende Angaben fallen auf den Servermodus zurück.
 */
export function resolveEffectiveCostMode(
  requested: unknown,
  env: EnvLike = process.env
): SafeCostMode {
  const serverMode = getCostMode(env);
  const clientMode =
    typeof requested === "string" &&
    (COST_MODES as readonly string[]).includes(requested)
      ? (requested as SafeCostMode)
      : serverMode;
  return stricterCostMode(serverMode, clientMode);
}

export function isFreeModel(model: Pick<ModelInfo, "costInputPer1mEur" | "costOutputPer1mEur">): boolean {
  return model.costInputPer1mEur === 0 && model.costOutputPer1mEur === 0;
}

export function calculateCostEur(
  model: Pick<ModelInfo, "costInputPer1mEur" | "costOutputPer1mEur">,
  inputTokens: number,
  outputTokens: number
): number {
  const safeInput = Number.isFinite(inputTokens) && inputTokens > 0 ? inputTokens : 0;
  const safeOutput = Number.isFinite(outputTokens) && outputTokens > 0 ? outputTokens : 0;
  const cost =
    (safeInput / 1_000_000) * model.costInputPer1mEur +
    (safeOutput / 1_000_000) * model.costOutputPer1mEur;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export function formatCostEur(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(2).replace(".", ",")} €`;
}

/**
 * Obergrenze der erwarteten Kosten eines Aufrufs für Vorab-Prüfungen
 * (konservativ: komplette Prompt-Länge als Input, max_tokens als Output).
 */
export function estimateMaxCostEur(
  model: Pick<ModelInfo, "costInputPer1mEur" | "costOutputPer1mEur">,
  promptChars: number,
  maxOutputTokens: number
): number {
  const estimatedInputTokens = Math.ceil(Math.max(promptChars, 0) / 3);
  return calculateCostEur(model, estimatedInputTokens, maxOutputTokens);
}
