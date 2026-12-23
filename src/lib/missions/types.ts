export const MISSION_STATUSES = [
  "draft",
  "planning",
  "awaiting_confirmation",
  "running",
  "awaiting_approval",
  "paused",
  "completed",
  "failed",
  "cancelled",
] as const;

export type MissionStatus = (typeof MISSION_STATUSES)[number];

export const COST_MODES = [
  "free_only",
  "byok_only",
  "user_approved_paid",
] as const;

export type CostMode = (typeof COST_MODES)[number];

export const ACTION_TYPES = [
  "analyze",
  "plan",
  "select_model",
  "read_document",
  "generate_result",
  "web_search",
  "modify_data",
  "send_email",
  "paid_service",
  "enable_integration",
] as const;

export type ActionType = (typeof ACTION_TYPES)[number];

export type RiskLevel = "low" | "medium" | "high";

export const AUTONOMY_LEVELS = ["assisted", "controlled", "extended"] as const;

export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];

export type PolicyRuleType = "privacy" | "cost" | "approval" | "source";

export interface PolicyRule {
  id: string;
  ruleType: PolicyRuleType;
  name: string;
  isActive: boolean;
  config: {
    requireEuOrZeroRetention?: boolean;
    requireApprovalForActions?: ActionType[];
    maxCostEurPerMission?: number;
    maxCostEurPerStep?: number;
    allowExternalWebSearch?: boolean;
    allowDocumentAnalysis?: boolean;
    requireSources?: boolean;
  };
}

export interface ActionEvaluationInput {
  actionType: ActionType;
  autonomyLevel?: AutonomyLevel;
  costMode: CostMode;
  estimatedCostEur: number;
  hasExplicitApproval: boolean;
  hasDocumentPermission?: boolean;
  usesExternalModel?: boolean;
  policies: PolicyRule[];
}

export type ActionDecision =
  | {
      allowed: true;
      riskLevel: RiskLevel;
      requiresApproval: false;
      reason: string;
    }
  | {
      allowed: false;
      riskLevel: RiskLevel;
      requiresApproval: boolean;
      blockedByPolicy: boolean;
      reason: string;
    };
