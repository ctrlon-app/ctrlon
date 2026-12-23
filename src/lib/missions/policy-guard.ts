import type { ActionDecision, ActionEvaluationInput } from "./types";

/**
 * Missionsspezifische Ergänzung zum bestehenden Action-Control-Gate.
 *
 * Schließt zwei Lücken, die für das Mission-Engine-MVP sicherheitsrelevant sind:
 * - `byok_only`: Kostenpflichtige Schritte benötigen trotzdem eine Freigabe.
 * - Datenschutz-Policy mit EU-/Zero-Retention-Anforderung: Externe Modelle
 *   benötigen eine Freigabe, solange keine Provider-Eignung verifiziert ist.
 */
export function applyMissionSafetyGuards(
  input: ActionEvaluationInput,
  decision: ActionDecision
): ActionDecision {
  if (!decision.allowed) return decision;

  const activePolicies = input.policies.filter((policy) => policy.isActive);

  if (
    input.costMode === "byok_only" &&
    input.estimatedCostEur > 0 &&
    !input.hasExplicitApproval
  ) {
    return {
      allowed: false,
      riskLevel: "high",
      requiresApproval: true,
      blockedByPolicy: false,
      reason:
        "Kostenpflichtige Aktionen im Modus byok_only benötigen eine ausdrückliche Freigabe.",
    };
  }

  if (input.usesExternalModel && !input.hasExplicitApproval) {
    const privacyPolicy = activePolicies.find(
      (policy) =>
        policy.ruleType === "privacy" &&
        policy.config.requireEuOrZeroRetention === true
    );

    if (privacyPolicy) {
      return {
        allowed: false,
        riskLevel: decision.riskLevel === "high" ? "high" : "medium",
        requiresApproval: true,
        blockedByPolicy: false,
        reason: `Policy "${privacyPolicy.name}" erfordert eine Freigabe für externe Modelle, solange keine EU-/Zero-Retention-Eignung verifiziert ist.`,
      };
    }
  }

  return decision;
}
