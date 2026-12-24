import type { ActionType, CostMode, PolicyRule } from "../missions/types.ts";

export type PrivacyTier = "eu_strict" | "zero_retention" | "standard";
export type BillingMode = "free" | "byok" | "paid";
export type ProviderKind = "openai-compatible" | "ai-gateway";

export interface ModelInfo {
  provider: string;
  slug: string;
  modelId: string;
  displayName: string;
  contextLength: number | null;
  costInputPer1mEur: number;
  costOutputPer1mEur: number;
  privacyTier: PrivacyTier;
  isAvailable: boolean;
  billingMode: BillingMode;
  strengths: string[];
  qualityScore: number;
  avgLatencyMs: number | null;
}

export interface ProviderConfig {
  key: string;
  displayName: string;
  kind: ProviderKind;
  baseUrl: string;
  apiKeyEnv: string;
  requiresKey: boolean;
  isConnected: boolean;
  billingMode: BillingMode;
  privacyTier: PrivacyTier;
  models: ModelInfo[];
  /** True für nutzerspezifische Provider (BYOK) mit eigener baseUrl. */
  isCustom?: boolean;
}

export interface ModelEvidence {
  modelSlug: string;
  taskType: string;
  qualityScore: number | null;
  reliabilityScore: number | null;
  avgCostEur: number | null;
  avgLatencyMs: number | null;
  verifiedRuns: number;
  source: string;
}

export interface TaskSpec {
  missionId: string;
  stepId: string | null;
  goal: string;
  taskType: string;
  actionType: ActionType;
  stepTitle: string;
  instructions: string;
  inputContext: string;
  expectedOutput: string;
  costMode: CostMode;
  maxOutputTokens: number;
  preferredModelSlug: string | null;
  agentKey: string | null;
}

export interface RouteRequest {
  task: TaskSpec;
  costMode: CostMode;
  requireEuOrZeroRetention: boolean;
  policies: PolicyRule[];
  catalog: ModelInfo[];
  evidence?: ModelEvidence[];
  hasExplicitApproval?: boolean;
}

export interface ModelRouteResult {
  selected: ModelInfo | null;
  alternatives: ModelInfo[];
  reason: string;
  blocked: boolean;
  requiresApproval: boolean;
  candidateCount: number;
}

export interface ModelCallResult {
  ok: boolean;
  text?: string;
  usage?: { inputTokens: number; outputTokens: number };
  costEur?: number;
  latencyMs: number;
  error?: string;
  errorCode?:
    | "not_configured"
    | "blocked"
    | "approval_required"
    | "provider_error"
    | "timeout"
    | "invalid_response"
    | "input_too_large";
}

export interface AgentDefinition {
  id: string | null;
  key: string;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  capabilities: string[];
  preferredModelSlug: string | null;
  isBuiltin: boolean;
  isActive: boolean;
  permissions: {
    canUseTools: string[];
    requiresApprovalFor: string[];
  };
}

export interface AgentRow {
  id: string;
  user_id: string;
  key: string;
  name: string;
  role: string;
  description: string;
  system_prompt: string;
  capabilities: string[] | null;
  preferred_model_slug: string | null;
  permissions_json: Record<string, unknown> | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ToolDefinition {
  key: string;
  name: string;
  description: string;
  actionTypes: ActionType[];
  kind: "model" | "knowledge" | "integration" | "internal";
  requiresApproval: boolean;
  available: boolean;
  unavailableReason?: string;
}

export interface CustomProviderRow {
  provider_key: string;
  display_name: string;
  base_url: string;
  api_key_env: string | null;
  secret_id?: string | null;
  models: string[] | null;
  is_enabled: boolean;
  billing_mode: string | null;
  privacy_tier: string | null;
}

export interface CapabilityRow {
  id?: string;
  slug: string;
  provider: string;
  display_name: string;
  cost_input_per_1m: number | string;
  cost_output_per_1m: number | string;
  privacy_tier: string;
  context_length: number | null;
  is_available: boolean;
  supports_json?: unknown;
}
