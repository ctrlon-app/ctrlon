export type PluginTransport = "native" | "rest" | "webhook" | "mcp";
export type PluginCapability = {
  key: string;
  label: string;
  description: string;
  risk: "low" | "medium" | "high";
  requiresApproval: boolean;
};
export type PluginDefinition = {
  key: string;
  name: string;
  category: "productivity" | "development" | "infrastructure" | "automation" | "research";
  description: string;
  transport: PluginTransport;
  capabilities: PluginCapability[];
};

export const pluginCatalog: PluginDefinition[] = [
  {
    key: "gmail",
    name: "Gmail",
    category: "productivity",
    description: "E-Mail lesen, suchen und vorbereiten. Versand bleibt freigabepflichtig.",
    transport: "native",
    capabilities: [
      { key: "email.search", label: "E-Mails suchen", description: "Nachrichten anhand von Absender, Zeitraum und Inhalt finden.", risk: "low", requiresApproval: false },
      { key: "email.read", label: "E-Mail lesen", description: "Freigegebene Nachrichteninhalte abrufen.", risk: "low", requiresApproval: false },
      { key: "email.draft", label: "Entwurf erstellen", description: "Eine E-Mail als Entwurf vorbereiten.", risk: "medium", requiresApproval: true },
      { key: "email.send", label: "E-Mail versenden", description: "Eine Nachricht extern versenden.", risk: "high", requiresApproval: true },
    ],
  },
  {
    key: "google-calendar",
    name: "Google Calendar",
    category: "productivity",
    description: "Kalendertermine und Verfügbarkeiten verwalten.",
    transport: "native",
    capabilities: [
      { key: "calendar.read", label: "Termine lesen", description: "Termine und Verfügbarkeiten abrufen.", risk: "low", requiresApproval: false },
      { key: "calendar.create", label: "Termin erstellen", description: "Einen neuen Kalendereintrag anlegen.", risk: "medium", requiresApproval: true },
      { key: "calendar.update", label: "Termin ändern", description: "Bestehende Kalendereinträge verändern.", risk: "high", requiresApproval: true },
    ],
  },
  {
    key: "github",
    name: "GitHub",
    category: "development",
    description: "Repositories, Issues und Pull Requests einsehen und bearbeiten.",
    transport: "native",
    capabilities: [
      { key: "github.repository.read", label: "Repository lesen", description: "Dateien und Repository-Metadaten abrufen.", risk: "low", requiresApproval: false },
      { key: "github.issue.create", label: "Issue erstellen", description: "Ein neues Issue anlegen.", risk: "medium", requiresApproval: true },
      { key: "github.pull_request.create", label: "Pull Request erstellen", description: "Einen Pull Request eröffnen.", risk: "high", requiresApproval: true },
    ],
  },
  {
    key: "supabase",
    name: "Supabase",
    category: "infrastructure",
    description: "Datenbank, Authentifizierung und Projektressourcen kontrolliert verwalten.",
    transport: "native",
    capabilities: [
      { key: "supabase.schema.read", label: "Schema lesen", description: "Tabellen- und Schema-Metadaten abrufen.", risk: "low", requiresApproval: false },
      { key: "supabase.sql.read", label: "Daten abfragen", description: "Freigegebene lesende Datenbankabfragen ausführen.", risk: "medium", requiresApproval: true },
      { key: "supabase.schema.write", label: "Schema ändern", description: "Datenbankschema verändern.", risk: "high", requiresApproval: true },
    ],
  },
  {
    key: "vercel",
    name: "Vercel",
    category: "infrastructure",
    description: "Deployments und Projektstatus verwalten.",
    transport: "native",
    capabilities: [
      { key: "vercel.deployment.read", label: "Deployments lesen", description: "Deployment-Status und Build-Informationen abrufen.", risk: "low", requiresApproval: false },
      { key: "vercel.deployment.create", label: "Deployment starten", description: "Ein neues Deployment auslösen.", risk: "high", requiresApproval: true },
    ],
  },
  {
    key: "mcp-server",
    name: "MCP-Server",
    category: "automation",
    description: "Externe Fähigkeiten über das Model Context Protocol anbinden. Server und Tools müssen vor Nutzung geprüft werden.",
    transport: "mcp",
    capabilities: [
      { key: "mcp.tool.invoke", label: "MCP-Tool aufrufen", description: "Ein explizit freigegebenes Tool eines geprüften MCP-Servers ausführen.", risk: "high", requiresApproval: true },
    ],
  },
];

export function getPluginDefinition(key: string) {
  return pluginCatalog.find((plugin) => plugin.key === key) ?? null;
}

export function resolveAvailableCapabilities(
  integrations: Array<{ plugin_key: string; status: string; granted_capabilities: string[] }>,
) {
  const active = new Map(
    integrations
      .filter((integration) => integration.status === "connected")
      .map((integration) => [integration.plugin_key, new Set(integration.granted_capabilities)]),
  );

  return pluginCatalog.flatMap((plugin) => {
    const grants = active.get(plugin.key);
    if (!grants) return [];
    return plugin.capabilities
      .filter((capability) => grants.has(capability.key))
      .map((capability) => ({ pluginKey: plugin.key, pluginName: plugin.name, ...capability }));
  });
}
