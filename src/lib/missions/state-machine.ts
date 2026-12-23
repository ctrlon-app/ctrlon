import type { MissionStatus } from "./types";

const ALLOWED_TRANSITIONS: Record<MissionStatus, readonly MissionStatus[]> = {
  draft: ["planning", "cancelled"],
  planning: ["awaiting_confirmation", "failed", "cancelled"],
  awaiting_confirmation: ["running", "planning", "cancelled"],
  running: ["awaiting_approval", "paused", "completed", "failed", "cancelled"],
  awaiting_approval: ["running", "paused", "cancelled"],
  paused: ["running", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

export function isTerminalStatus(status: MissionStatus): boolean {
  return ALLOWED_TRANSITIONS[status].length === 0;
}

export function getAllowedTransitions(
  status: MissionStatus
): readonly MissionStatus[] {
  return ALLOWED_TRANSITIONS[status];
}

export function canTransition(
  from: MissionStatus,
  to: MissionStatus
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertTransition(
  from: MissionStatus,
  to: MissionStatus
): MissionStatus {
  if (!canTransition(from, to)) {
    throw new Error(
      `Ungültiger Missions-Zustandsübergang: "${from}" -> "${to}".`
    );
  }
  return to;
}
