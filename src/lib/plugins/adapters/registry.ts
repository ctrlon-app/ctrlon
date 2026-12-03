import type { PluginAdapter } from "@/lib/plugins/adapters/types";

/**
 * Only adapters explicitly imported and registered here can ever execute.
 * No dynamic module loading, user-provided code, or arbitrary MCP endpoint.
 */
const adapters = new Map<string, PluginAdapter>();

export function getPluginAdapter(pluginKey: string): PluginAdapter | null {
  return adapters.get(pluginKey) ?? null;
}

export function listRegisteredAdapterKeys(): string[] {
  return [...adapters.keys()];
}
