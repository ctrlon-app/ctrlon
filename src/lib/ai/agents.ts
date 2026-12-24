import type { ActionType } from "../missions/types.ts";
import type { AgentDefinition, AgentRow } from "./types.ts";

export const BUILTIN_AGENTS: AgentDefinition[] = [
  {
    id: null,
    key: "planner",
    name: "Planer",
    role: "planning",
    description:
      "Zerlegt Ziele in ausführbare Schritte, erkennt Abhängigkeiten und wählt passende Wege.",
    systemPrompt:
      "Du bist der Planer-Agent von CTRLON. Du zerlegst Ziele in klare, prüfbare Schritte. Antworte strukturiert auf Deutsch und erfinde keine Fakten.",
    capabilities: ["plan", "analyze", "select_model"],
    preferredModelSlug: "apinex/free/qwen-3.8-max",
    isBuiltin: true,
    isActive: true,
    permissions: { canUseTools: ["model_generate"], requiresApprovalFor: [] },
  },
  {
    id: null,
    key: "researcher",
    name: "Rechercheur",
    role: "research",
    description:
      "Arbeitet mit deinem Wissen und Dokumenten, fasst Quellen zusammen und kennzeichnet Lücken.",
    systemPrompt:
      "Du bist der Recherche-Agent von CTRLON. Nutze ausschließlich die bereitgestellten Quellen und kennzeichne klar, wenn Informationen fehlen.",
    capabilities: ["read_document", "web_search", "analyze", "recherche", "research"],
    preferredModelSlug: "apinex/free/glm-5.3-flash",
    isBuiltin: true,
    isActive: true,
    permissions: { canUseTools: ["model_generate", "knowledge_search"], requiresApprovalFor: ["web_search"] },
  },
  {
    id: null,
    key: "analyst",
    name: "Analyst",
    role: "analysis",
    description:
      "Prüft Informationen kritisch, bewertet Risiken und liefert nachvollziehbare Schlussfolgerungen.",
    systemPrompt:
      "Du bist der Analyse-Agent von CTRLON. Trenne belegte Fakten von Annahmen und nenne Unsicherheiten.",
    capabilities: ["analyze", "generate_result", "analyse", "analysis"],
    preferredModelSlug: "apinex/free/kimi-k3",
    isBuiltin: true,
    isActive: true,
    permissions: { canUseTools: ["model_generate", "knowledge_search"], requiresApprovalFor: [] },
  },
  {
    id: null,
    key: "writer",
    name: "Texter",
    role: "writing",
    description:
      "Erstellt Ergebnisse, Berichte und Texte auf Basis des Plans und der Zwischenergebnisse.",
    systemPrompt:
      "Du bist der Texter-Agent von CTRLON. Erstelle ein klares, direkt nutzbares Ergebnis auf Deutsch.",
    capabilities: ["generate_result", "analyze", "text", "writing"],
    preferredModelSlug: "apinex/free/deepseek-v4.1-flash",
    isBuiltin: true,
    isActive: true,
    permissions: { canUseTools: ["model_generate", "knowledge_search"], requiresApprovalFor: [] },
  },
  {
    id: null,
    key: "reviewer",
    name: "Prüfer",
    role: "review",
    description:
      "Prüft Ergebnisse auf Vollständigkeit, Fehler und Regelkonformität, bevor sie abgeschlossen werden.",
    systemPrompt:
      "Du bist der Prüfer-Agent von CTRLON. Prüfe das Ergebnis kritisch, liste Mängel und konkrete Verbesserungen auf.",
    capabilities: ["analyze", "review", "generate_result"],
    preferredModelSlug: "apinex/free/kimi-k3",
    isBuiltin: true,
    isActive: true,
    permissions: { canUseTools: ["model_generate"], requiresApprovalFor: [] },
  },
  {
    id: null,
    key: "automation",
    name: "Automatisierer",
    role: "automation",
    description:
      "Führt kontrollierte Änderungen und Integrationen aus. Kritische Aktionen laufen nur mit Freigabe.",
    systemPrompt:
      "Du bist der Automatisierungs-Agent von CTRLON. Bereite Aktionen vor und erkläre Folgen präzise.",
    capabilities: ["modify_data", "send_email", "enable_integration", "paid_service", "automation"],
    preferredModelSlug: "apinex/free/deepseek-v4.1-flash",
    isBuiltin: true,
    isActive: true,
    permissions: {
      canUseTools: ["model_generate", "mission_context_update", "email_send"],
      requiresApprovalFor: ["modify_data", "send_email", "enable_integration", "paid_service"],
    },
  },
];

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function mapAgentRow(row: AgentRow): AgentDefinition {
  const permissions = row.permissions_json ?? {};
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    role: row.role,
    description: row.description,
    systemPrompt: row.system_prompt,
    capabilities: row.capabilities ?? [],
    preferredModelSlug: row.preferred_model_slug,
    isBuiltin: false,
    isActive: row.is_active,
    permissions: {
      canUseTools: normalizeStringArray(permissions.canUseTools),
      requiresApprovalFor: normalizeStringArray(permissions.requiresApprovalFor),
    },
  };
}

export function mergeAgents(customRows: AgentRow[]): AgentDefinition[] {
  return [...BUILTIN_AGENTS, ...customRows.map(mapAgentRow)];
}

export function selectAgentForStep(options: {
  actionType: ActionType;
  taskType: string;
  agents: AgentDefinition[];
  preferredAgentKey?: string | null;
}): AgentDefinition | null {
  const active = options.agents.filter((agent) => agent.isActive);
  if (active.length === 0) return null;

  if (options.preferredAgentKey) {
    const preferred = active.find((agent) => agent.key === options.preferredAgentKey);
    if (preferred) return preferred;
  }

  let best: AgentDefinition | null = null;
  let bestScore = -1;
  const taskType = options.taskType.toLowerCase();

  for (const agent of active) {
    let score = 0;
    const capabilities = agent.capabilities.map((item) => item.toLowerCase());
    if (capabilities.includes(options.actionType.toLowerCase())) score += 4;
    if (capabilities.includes(taskType)) score += 2;
    if (agent.isBuiltin) score += 0.5;
    if (score > bestScore) {
      best = agent;
      bestScore = score;
    }
  }

  return best;
}

export function getAgentByKey(
  agents: AgentDefinition[],
  key: string | null | undefined
): AgentDefinition | null {
  if (!key) return null;
  return agents.find((agent) => agent.key === key) ?? null;
}
