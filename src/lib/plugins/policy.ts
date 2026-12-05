import type { PluginCapability } from "@/lib/plugins/registry";

export type PluginIntegrationState = {
  status: "pending_setup" | "connected" | "disabled";
  grantedCapabilities: string[];
  requireApproval: boolean;
};

export type CapabilityDecision =
  | { allowed: true; reason: "capability_granted" }
  | {
      allowed: false;
      reason:
        | "integration_not_connected"
        | "capability_not_granted"
        | "approval_required"
        | "capability_not_in_catalog";
    };

/**
 * Server-side policy decision. Callers must derive approval state from a
 * trusted server-side approval record; never pass a client-supplied boolean.
 */
export function evaluateCapabilityAccess(input: {
  integration: PluginIntegrationState;
  capability: PluginCapability | null;
  trustedApprovalRecorded: boolean;
}): CapabilityDecision {
  if (!input.capability) {
    return { allowed: false, reason: "capability_not_in_catalog" };
  }

  if (input.integration.status !== "connected") {
    return { allowed: false, reason: "integration_not_connected" };
  }

  if (!input.integration.grantedCapabilities.includes(input.capability.key)) {
    return { allowed: false, reason: "capability_not_granted" };
  }

  if (
    (input.integration.requireApproval || input.capability.requiresApproval) &&
    !input.trustedApprovalRecorded
  ) {
    return { allowed: false, reason: "approval_required" };
  }

  return { allowed: true, reason: "capability_granted" };
}
