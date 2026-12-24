import type { CostMode, MissionStatus, RiskLevel } from "./types";

export interface MissionRow {
  id: string;
  user_id: string;
  goal: string;
  task_type: string;
  status: MissionStatus;
  cost_mode: CostMode;
  context_json: Record<string, unknown>;
  active_plan_version: number;
  created_at: string;
  updated_at: string;
}

export type MissionStepStatus =
  | "pending"
  | "awaiting_approval"
  | "running"
  | "completed"
  | "failed"
  | "skipped"
  | "cancelled";

export interface MissionStepRow {
  id: string;
  mission_id: string;
  user_id: string;
  plan_version: number;
  step_order: number;
  title: string;
  action_type: string;
  risk_level: RiskLevel;
  status: MissionStepStatus;
  capability_id: string | null;
  model_slug: string | null;
  input_json: Record<string, unknown>;
  output_json: Record<string, unknown> | null;
  error_json: Record<string, unknown> | null;
  attempt_count: number;
  created_at: string;
  updated_at: string;
}

export type ApprovalStatus = "pending" | "approved" | "denied" | "expired";

export interface ApprovalRow {
  id: string;
  user_id: string;
  mission_id: string;
  step_id: string | null;
  action_type: string;
  risk_level: RiskLevel;
  reason: string;
  estimated_cost_eur: number | string;
  status: ApprovalStatus;
  decided_at: string | null;
  expires_at: string;
  created_at: string;
}

export type AuditActor = "user" | "system" | "optimizer" | "policy";

export interface AuditEventRow {
  id: string;
  user_id: string;
  mission_id: string | null;
  step_id: string | null;
  actor: AuditActor;
  event_type: string;
  payload_json: Record<string, unknown>;
  created_at: string;
}

export interface MissionDetail {
  mission: MissionRow;
  steps: MissionStepRow[];
  approvals: ApprovalRow[];
  auditEvents: AuditEventRow[];
  evaluations: MissionEvaluationRow[];
  runLogs: MissionRunLogRow[];
}

export interface MissionEvaluationRow {
  id: string;
  user_id: string;
  mission_id: string;
  passed_checks: boolean;
  criteria_json: Record<string, unknown>;
  user_rating: number | null;
  correction_notes: string | null;
  created_at: string;
}

export interface MissionRunLogRow {
  id: string;
  mission_id: string | null;
  run_id: string | null;
  step_id: string | null;
  agent_key: string | null;
  level: string;
  event_type: string;
  message: string;
  data_json: Record<string, unknown>;
  created_at: string;
}
