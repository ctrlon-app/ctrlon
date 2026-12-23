import type { ActionType } from "../missions/types.ts";
import type { EnvLike } from "./pricing.ts";
import type { ToolDefinition } from "./types.ts";

export function listTools(options: {
  hasConnectedModel: boolean;
  env?: EnvLike;
}): ToolDefinition[] {
  const env = options.env ?? process.env;
  const emailConfigured = Boolean(env.RESEND_API_KEY);

  return [
    {
      key: "model_generate",
      name: "Modell-Aufruf",
      description:
        "Führt Analyse-, Planungs- oder Textschritte über ein verbundenes Modell aus.",
      actionTypes: ["analyze", "plan", "select_model", "generate_result"],
      kind: "model",
      requiresApproval: false,
      available: options.hasConnectedModel,
      unavailableReason: options.hasConnectedModel
        ? undefined
        : "Kein Modell-Provider ist verbunden.",
    },
    {
      key: "knowledge_search",
      name: "Wissenssuche",
      description:
        "Sucht in deinen gespeicherten Wissensquellen und Mission-Memories nach relevanten Ausschnitten.",
      actionTypes: ["read_document", "analyze", "generate_result"],
      kind: "knowledge",
      requiresApproval: false,
      available: true,
    },
    {
      key: "web_search",
      name: "Websuche",
      description:
        "Externe Websuche. Nur verfügbar, wenn ein Suchanbieter konfiguriert ist.",
      actionTypes: ["web_search"],
      kind: "integration",
      requiresApproval: true,
      available: false,
      unavailableReason:
        "Kein Suchanbieter konfiguriert. Der Schritt kann nicht automatisch ausgeführt werden.",
    },
    {
      key: "email_send",
      name: "E-Mail-Versand",
      description:
        "Sendet eine E-Mail über die konfigurierte Resend-Integration. Immer freigabepflichtig.",
      actionTypes: ["send_email"],
      kind: "integration",
      requiresApproval: true,
      available: emailConfigured,
      unavailableReason: emailConfigured
        ? undefined
        : "RESEND_API_KEY ist nicht konfiguriert.",
    },
    {
      key: "mission_context_update",
      name: "Missionskontext aktualisieren",
      description:
        "Aktualisiert den Kontext der Mission (z. B. gespeicherte Variablen) nach ausdrücklicher Freigabe.",
      actionTypes: ["modify_data"],
      kind: "internal",
      requiresApproval: true,
      available: true,
    },
    {
      key: "paid_service",
      name: "Kostenpflichtiger Dienst",
      description:
        "Externe kostenpflichtige Aktion. Nur mit Freigabe und passendem Kostenmodus.",
      actionTypes: ["paid_service"],
      kind: "integration",
      requiresApproval: true,
      available: false,
      unavailableReason: "Keine kostenpflichtige Integration ist freigeschaltet.",
    },
    {
      key: "integration_enable",
      name: "Integration aktivieren",
      description:
        "Aktiviert eine externe Integration. Nur mit ausdrücklicher Freigabe.",
      actionTypes: ["enable_integration"],
      kind: "integration",
      requiresApproval: true,
      available: false,
      unavailableReason: "Keine Integration ist zur Aktivierung hinterlegt.",
    },
  ];
}

export function selectToolForAction(
  actionType: ActionType,
  tools: ToolDefinition[]
): ToolDefinition | null {
  const matching = tools.filter((tool) => tool.actionTypes.includes(actionType));
  return matching.find((tool) => tool.available) ?? matching[0] ?? null;
}

export function getToolByKey(
  tools: ToolDefinition[],
  key: string | null | undefined
): ToolDefinition | null {
  if (!key) return null;
  return tools.find((tool) => tool.key === key) ?? null;
}
