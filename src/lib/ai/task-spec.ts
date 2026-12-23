import type { ActionType, CostMode } from "../missions/types.ts";
import type { TaskSpec } from "./types.ts";

export interface TaskSpecInput {
  missionId: string;
  stepId: string | null;
  goal: string;
  taskType: string;
  actionType: ActionType;
  stepTitle: string;
  costMode: CostMode;
  stepInput: Record<string, unknown>;
  previousOutputs: Array<{ stepOrder: number; title: string; output: string }>;
  knowledgeContext: string;
  agentKey?: string | null;
  preferredModelSlug?: string | null;
}

const INSTRUCTIONS_BY_ACTION: Record<ActionType, string> = {
  analyze:
    "Analysiere die Aufgabe gründlich. Nenne belegte Befunde, Annahmen und offene Fragen. Strukturiere das Ergebnis mit klaren Zwischenüberschriften.",
  plan:
    "Erstelle einen präzisen, ausführbaren Plan mit konkreten Schritten, Abhängigkeiten und erwarteten Ergebnissen.",
  select_model:
    "Empfehle einen geeigneten Ansatz und begründe die Wahl nachvollziehbar anhand von Qualität, Kosten und Risiko.",
  read_document:
    "Fasse die bereitgestellten Wissensausschnitte zusammen, nenne Quellen und kennzeichne fehlende Informationen.",
  generate_result:
    "Erzeuge das finale, direkt nutzbare Ergebnis für das Ziel. Liefere es vollständig und ohne Platzhalter.",
  web_search:
    "Bereite eine strukturierte Recherchefrage vor und werte die bereitgestellten Suchinformationen aus.",
  modify_data:
    "Beschreibe präzise, welche Daten geändert werden sollen, und begründe die Änderung.",
  send_email:
    "Formuliere die E-Mail klar und präzise mit Betreff und Inhalt.",
  paid_service:
    "Beschreibe die kostenpflichtige Aktion, ihre erwarteten Kosten und Alternativen.",
  enable_integration:
    "Beschreibe die zu aktivierende Integration, ihre Berechtigungen und Auswirkungen.",
};

export function buildTaskSpec(input: TaskSpecInput): TaskSpec {
  const extraInstruction =
    typeof input.stepInput.instructions === "string"
      ? input.stepInput.instructions.trim()
      : "";
  const instructions = [INSTRUCTIONS_BY_ACTION[input.actionType], extraInstruction]
    .filter((part) => part.length > 0)
    .join("\n\n");

  const previousText =
    input.previousOutputs.length > 0
      ? input.previousOutputs
          .map(
            (item) =>
              `Schritt ${item.stepOrder} – ${item.title}:\n${item.output.slice(0, 4000)}`
          )
          .join("\n\n")
      : "Keine vorherigen Ergebnisse.";

  const inputContext = [
    `Ziel: ${input.goal}`,
    `Aufgabentyp: ${input.taskType}`,
    `Aktueller Schritt: ${input.stepTitle}`,
    `Bisherige Ergebnisse:\n${previousText}`,
    input.knowledgeContext.length > 0
      ? `Relevantes Wissen:\n${input.knowledgeContext}`
      : "Kein zusätzliches Wissen gefunden.",
  ].join("\n\n");

  return {
    missionId: input.missionId,
    stepId: input.stepId,
    goal: input.goal,
    taskType: input.taskType,
    actionType: input.actionType,
    stepTitle: input.stepTitle,
    instructions,
    inputContext,
    expectedOutput:
      input.actionType === "generate_result"
        ? "Vollständiges, direkt nutzbares Ergebnis."
        : "Strukturierte, nachvollziehbare Ausgabe mit Quellen-/Annahmenkennzeichnung.",
    costMode: input.costMode,
    maxOutputTokens: 1400,
    preferredModelSlug: input.preferredModelSlug ?? null,
    agentKey: input.agentKey ?? null,
  };
}

export function buildUserPrompt(task: TaskSpec): string {
  return [
    task.instructions,
    "",
    "Kontext:",
    task.inputContext,
    "",
    `Erwartete Ausgabe: ${task.expectedOutput}`,
  ].join("\n");
}
