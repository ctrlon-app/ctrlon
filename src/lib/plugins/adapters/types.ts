import type { PluginTransport } from "@/lib/plugins/registry";

export type PluginExecutionContext = {
  userId: string;
  integrationId: string;
  missionId: string | null;
  capabilityKey: string;
  requestId: string;
  signal: AbortSignal;
};

export type PluginExecutionInput = {
  /**
   * Validated capability-specific input. Adapters must validate it again
   * against their own strict schema before calling an external service.
   */
  input: unknown;
};

export type PluginExecutionResult = {
  output: unknown;
  summary: string;
};

export interface PluginAdapter {
  readonly pluginKey: string;
  readonly transport: PluginTransport;
  execute(
    context: PluginExecutionContext,
    request: PluginExecutionInput,
  ): Promise<PluginExecutionResult>;
}
