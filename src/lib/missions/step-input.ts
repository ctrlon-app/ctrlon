const STEP_INPUT_COST_KEY = "estimated_cost_eur";
const STEP_INPUT_DOCUMENT_PERMISSION_KEY = "has_document_permission";

/**
 * Liest serverseitig gespeicherte Schritt-Metadaten defensiv aus `input_json`.
 * Ungültige oder fehlende Werte fallen auf die sicheren Defaults zurück.
 */
export function readStepCostAndPermission(input: unknown): {
  estimatedCostEur: number;
  hasDocumentPermission: boolean;
} {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { estimatedCostEur: 0, hasDocumentPermission: false };
  }

  const record = input as Record<string, unknown>;
  const rawCost = record[STEP_INPUT_COST_KEY];
  const estimatedCostEur =
    typeof rawCost === "number" && Number.isFinite(rawCost) && rawCost >= 0
      ? rawCost
      : 0;

  return {
    estimatedCostEur,
    hasDocumentPermission: record[STEP_INPUT_DOCUMENT_PERMISSION_KEY] === true,
  };
}

/**
 * Speichert validierte Schritt-Metadaten zusammen mit optionalen Nutzereingaben.
 * Die serverseitig validierten Werte überschreiben gleichnamige Eingabefelder.
 */
export function buildStoredStepInput(
  inputJson: Record<string, unknown> | undefined,
  estimatedCostEur: number,
  hasDocumentPermission: boolean
): Record<string, unknown> {
  return {
    ...(inputJson ?? {}),
    [STEP_INPUT_COST_KEY]: estimatedCostEur,
    [STEP_INPUT_DOCUMENT_PERMISSION_KEY]: hasDocumentPermission,
  };
}
