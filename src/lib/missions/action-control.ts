import type {
  ActionDecision,
  ActionEvaluationInput,
  ActionType,
  RiskLevel,
} from "./types";

const BASE_RISK_BY_ACTION: Record<ActionType, RiskLevel> = {
  analyze: "low",
  plan: "low",
  select_model: "low",
  generate_result: "low",
  read_document: "medium",
  web_search: "medium",
  modify_data: "high",
  send_email: "high",
  paid_service: "high",
  enable_integration: "high",
};

const ALWAYS_REQUIRE_APPROVAL: ReadonlySet<ActionType> = new Set([
  "modify_data",
  "send_email",
  "paid_service",
  "enable_integration",
]);

/**
 * Serverseitiges Action-Control-Gate.
 * Wichtig: Eine vorherige Plan-Bestätigung ersetzt niemals die Freigabe
 * für eine kritische Einzelaktion (`hasExplicitApproval` bezieht sich immer
 * auf den konkreten Schritt / den konkreten Approvals-Eintrag).
 */
export function evaluateActionPolicy(
  input: ActionEvaluationInput
): ActionDecision {
  const riskLevel = BASE_RISK_BY_ACTION[input.actionType];
  const activePolicies = input.policies.filter((p) => p.isActive);

  // 1) Harte Kostenmodus-Sperre (niemals still auf kostenpflichtig wechseln)
  if (input.estimatedCostEur > 0) {
    if (input.costMode === "free_only") {
      return {
        allowed: false,
        riskLevel: "high",
        requiresApproval: false,
        blockedByPolicy: true,
        reason:
          "Im Modus free_only sind keine kostenpflichtigen Aktionen erlaubt.",
      };
    }

    if (input.costMode === "user_approved_paid" && !input.hasExplicitApproval) {
      return {
        allowed: false,
        riskLevel: "high",
        requiresApproval: true,
        blockedByPolicy: false,
        reason:
          "Kostenpflichtige Ausführung benötigt eine ausdrückliche Freigabe.",
      };
    }
  }

  // 2) Nutzer-Policies prüfen (Kostenlimits, Datenschutz, Aktionssperren)
  for (const policy of activePolicies) {
    const cfg = policy.config;

    if (
      policy.ruleType === "cost" &&
      typeof cfg.maxCostEurPerStep === "number" &&
      input.estimatedCostEur > cfg.maxCostEurPerStep
    ) {
      return {
        allowed: false,
        riskLevel: "high",
        requiresApproval: true,
        blockedByPolicy: true,
        reason: `Policy "${policy.name}" blockiert Kosten über ${cfg.maxCostEurPerStep.toFixed(2)} € pro Schritt.`,
      };
    }

    if (
      policy.ruleType === "privacy" &&
      cfg.requireEuOrZeroRetention &&
      input.usesExternalModel
    ) {
      // Die eigentliche Provider-Eignung prüft zusätzlich der Optimizer/Policy-Guard.
      if (!input.hasExplicitApproval && riskLevel === "high") {
        return {
          allowed: false,
          riskLevel: "high",
          requiresApproval: true,
          blockedByPolicy: false,
          reason: `Policy "${policy.name}" erfordert Freigabe für externe Verarbeitung.`,
        };
      }
    }

    if (
      policy.ruleType === "approval" &&
      cfg.requireApprovalForActions?.includes(input.actionType) &&
      !input.hasExplicitApproval &&
      !(input.autonomyLevel === "extended" && riskLevel === "low")
    ) {
      return {
        allowed: false,
        riskLevel: riskLevel === "low" ? "medium" : riskLevel,
        requiresApproval: true,
        blockedByPolicy: false,
        reason: `Policy "${policy.name}" verlangt eine ausdrückliche Freigabe für "${input.actionType}".`,
      };
    }

    if (
      policy.ruleType === "source" &&
      input.actionType === "web_search" &&
      cfg.allowExternalWebSearch === false
    ) {
      return {
        allowed: false,
        riskLevel: "medium",
        requiresApproval: false,
        blockedByPolicy: true,
        reason: `Policy "${policy.name}" untersagt externe Websuchen.`,
      };
    }
  }

  // 3) Grundregeln für mittlere/hohe Aktionsrisiken
  if (input.actionType === "read_document" && !input.hasDocumentPermission) {
    return {
      allowed: false,
      riskLevel: "medium",
      requiresApproval: true,
      blockedByPolicy: false,
      reason: "Dokumentanalyse benötigt eine explizite Berechtigung.",
    };
  }

  if (
    ALWAYS_REQUIRE_APPROVAL.has(input.actionType) &&
    !input.hasExplicitApproval
  ) {
    return {
      allowed: false,
      riskLevel: "high",
      requiresApproval: true,
      blockedByPolicy: false,
      reason: `Aktion "${input.actionType}" ist kritisch und benötigt eine ausdrückliche Freigabe.`,
    };
  }

  if (input.autonomyLevel === "assisted" && !input.hasExplicitApproval) {
    return {
      allowed: false,
      riskLevel,
      requiresApproval: true,
      blockedByPolicy: false,
      reason:
        "Die Autonomiestufe \"assisted\" erfordert eine ausdrückliche Freigabe für jeden Schritt.",
    };
  }

  return {
    allowed: true,
    riskLevel,
    requiresApproval: false,
    reason: "Innerhalb der aktiven Regeln freigegeben.",
  };
}

/**
 * Prüft das missionsweite Kostenlimit aus aktiven Cost-Policies.
 * `currentCostEur` ist die bereits angefallene Summe der Mission,
 * `nextEstimatedEur` die geschätzten Maximal-Kosten des nächsten Schritts.
 */
export function evaluateMissionBudget(input: {
  policies: import("./types").PolicyRule[];
  currentCostEur: number;
  nextEstimatedEur: number;
}): {
  allowed: boolean;
  limitEur?: number;
  policyName?: string;
  reason?: string;
} {
  let strictest: { limit: number; name: string } | null = null;
  for (const policy of input.policies) {
    if (!policy.isActive || policy.ruleType !== "cost") continue;
    const limit = policy.config.maxCostEurPerMission;
    if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 0) continue;
    if (!strictest || limit < strictest.limit) {
      strictest = { limit, name: policy.name };
    }
  }
  if (!strictest) return { allowed: true };
  const projected = input.currentCostEur + Math.max(input.nextEstimatedEur, 0);
  if (projected > strictest.limit + 1e-9) {
    return {
      allowed: false,
      limitEur: strictest.limit,
      policyName: strictest.name,
      reason: `Policy "${strictest.name}" blockiert Kosten über ${strictest.limit.toFixed(2)} € pro Mission (bereits ${input.currentCostEur.toFixed(2)} €, geplant +${input.nextEstimatedEur.toFixed(2)} €).`,
    };
  }
  return { allowed: true, limitEur: strictest.limit, policyName: strictest.name };
}
