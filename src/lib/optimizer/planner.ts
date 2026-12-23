import type { ActionType, CostMode, PolicyRule, RiskLevel } from "../missions/types.ts";
import type { PlanVariant } from "../learning/types.ts";
import { evaluateActionPolicy } from "../missions/action-control.ts";
import { applyMissionSafetyGuards } from "../missions/policy-guard.ts";
import { routeModel } from "../ai/router.ts";
import { estimateMaxCostEur } from "../ai/pricing.ts";
import type { ModelEvidence, ModelInfo, TaskSpec } from "../ai/types.ts";

export interface PlannerInput {
  goal: string;
  taskType: string;
  costMode: CostMode;
  catalog: ModelInfo[];
  evidence?: ModelEvidence[];
  policies?: PolicyRule[];
  requireEuOrZeroRetention?: boolean;
  memoryContext?: string;
  learningContext?: string;
  /**
   * Strukturvariante aus der Learning Engine (Policy Controller). Ändert nur
   * den Planaufbau; Sicherheits-, Kosten- und Freigaberegeln bleiben unberührt.
   */
  planVariant?: PlanVariant;
}

export interface RecommendedStep {
  step_order: number;
  title: string;
  action_type: ActionType;
  model_slug: string | null;
  estimated_cost_eur: number;
  requires_document_permission: boolean;
  input_json: Record<string, unknown>;
  rationale: string;
  risk_level: RiskLevel;
  agent_key: string | null;
  requires_approval: boolean;
}

export interface PlanAlternative {
  key: string;
  name: string;
  description: string;
  estimated_cost_eur: number;
  step_count: number;
  tradeoff: string;
}

export interface OptimizerRecommendation {
  detected_intent: string;
  summary: string;
  recommended_path: string;
  plan_variant: PlanVariant;
  steps: RecommendedStep[];
  alternatives: PlanAlternative[];
  estimated_cost_eur: number;
  requires_approval: boolean;
  notes: string[];
}

type Intent = "research" | "analysis" | "text" | "automation" | "general";

const INTENT_KEYWORDS: Record<Exclude<Intent, "general">, string[]> = {
  research: [
    "recherch",
    "studie",
    "quellen",
    "vergleich",
    "markt",
    "wettbewerb",
    "interview",
    "umfrage",
    "literatur",
  ],
  analysis: [
    "analys",
    "auswert",
    "bewert",
    "prüf",
    "risiko",
    "kennzahl",
    "kpi",
    "statistik",
    "diagnose",
    "audit",
  ],
  text: [
    "schreib",
    "text",
    "artikel",
    "bericht",
    "mail",
    "e-mail",
    "anschreiben",
    "konzept",
    "präsentation",
    "übersetz",
    "zusammenfass",
  ],
  automation: [
    "automatis",
    "workflow",
    "integration",
    "daten",
    "aktualisier",
    "import",
    "export",
    "sync",
    "änder",
    "versend",
  ],
};

const AGENT_BY_ACTION: Record<ActionType, string> = {
  analyze: "analyst",
  plan: "planner",
  select_model: "planner",
  read_document: "researcher",
  generate_result: "writer",
  web_search: "researcher",
  modify_data: "automation",
  send_email: "automation",
  paid_service: "automation",
  enable_integration: "automation",
};

interface StepTemplate {
  title: string;
  action_type: ActionType;
  depends_on: number[];
  instructions: string;
  parallel_group?: string;
  rationale: string;
}

export function detectIntent(goal: string, taskType: string): Intent {
  const normalizedType = taskType.toLowerCase();
  if (normalizedType.includes("recherch") || normalizedType.includes("research")) return "research";
  if (normalizedType.includes("analys")) return "analysis";
  if (normalizedType.includes("text") || normalizedType.includes("schreib")) return "text";
  if (normalizedType.includes("automation") || normalizedType.includes("automatis")) {
    return "automation";
  }

  const lower = goal.toLowerCase();
  for (const intent of ["research", "analysis", "text", "automation"] as const) {
    if (INTENT_KEYWORDS[intent].some((keyword) => lower.includes(keyword))) {
      return intent;
    }
  }
  return "general";
}

function scopeStep(): StepTemplate {
  return {
    title: "Ziel und Rahmen klären",
    action_type: "analyze",
    depends_on: [],
    instructions:
      "Kläre Ziel, Rahmenbedingungen, Zielgruppe und Erfolgskriterien der Mission. Liste offene Annahmen.",
    rationale: "Schafft eine gemeinsame Ausgangslage für alle weiteren Schritte.",
  };
}

function verificationStep(lastOrder: number, titleSuffix?: string): StepTemplate {
  return {
    title: titleSuffix ?? "Ergebnis prüfen und Qualität sichern",
    action_type: "analyze",
    depends_on: [lastOrder],
    instructions:
      "Prüfe das Ergebnis auf Vollständigkeit, Widersprüche, Risiken und Einhaltung der Vorgaben. Dokumentiere offene Punkte und konkrete Verbesserungen.",
    rationale:
      "Zusätzliche Prüfung vor dem Abschluss erhöht Zuverlässigkeit und Ergebnisqualität.",
  };
}

function buildStepTemplates(
  intent: Intent,
  variant: PlanVariant = "balanced"
): StepTemplate[] {
  if (variant === "fast") {
    if (intent === "research") {
      return [
        scopeStep(),
        {
          title: "Quellen und Wissen auswerten",
          action_type: "analyze",
          depends_on: [1],
          instructions:
            "Werte die bereitgestellten Wissensquellen aus. Nenne Kernaussagen, Quellen, Widersprüche und Lücken.",
          rationale: "Führt Recherche und Gegenprüfung in einem Schritt zusammen.",
        },
        {
          title: "Rechercheergebnis ausarbeiten",
          action_type: "generate_result",
          depends_on: [2],
          instructions:
            "Fasse die Ergebnisse zu einem strukturierten Bericht mit Quellen und offenen Punkten zusammen.",
          rationale: "Erzeugt das nutzbare Endergebnis.",
        },
      ];
    }
    if (intent === "analysis") {
      return [
        scopeStep(),
        {
          title: "Daten, Fakten und Risiken analysieren",
          action_type: "analyze",
          depends_on: [1],
          instructions:
            "Analysiere die verfügbaren Informationen systematisch und prüfe zugleich Risiken und Gegenargumente.",
          rationale: "Kompakte Analyse ohne getrennten Gegenprüfungsschritt.",
        },
        {
          title: "Analyseergebnis ausarbeiten",
          action_type: "generate_result",
          depends_on: [2],
          instructions:
            "Erstelle ein nachvollziehbares Analyseergebnis mit Empfehlungen und nächsten Schritten.",
          rationale: "Führt die Analyse in ein entscheidungsfähiges Ergebnis.",
        },
      ];
    }
    if (intent === "text") {
      return [
        scopeStep(),
        {
          title: "Inhalt entwerfen und ausarbeiten",
          action_type: "generate_result",
          depends_on: [1],
          instructions:
            "Erstelle einen vollständigen, direkt nutzbaren Entwurf auf Basis des Ziels und der geklärten Rahmenbedingungen.",
          rationale: "Erzeugt das Ergebnis in einem Schritt; die Prüfung erfolgt durch den Nutzer.",
        },
      ];
    }
    if (intent === "automation") {
      return [
        scopeStep(),
        {
          title: "Änderung vorbereiten und ausführen",
          action_type: "modify_data",
          depends_on: [1],
          instructions:
            "Führe die geplante Änderung am Missionskontext aus. Diese Aktion ist freigabepflichtig.",
          rationale:
            "Kritische Aktion – bleibt durch Action Control immer freigabepflichtig.",
        },
        {
          title: "Ergebnis dokumentieren",
          action_type: "generate_result",
          depends_on: [2],
          instructions:
            "Dokumentiere die durchgeführte Änderung, das Ergebnis und mögliche Folgeaufgaben.",
          rationale: "Macht die Aktion nachvollziehbar.",
        },
      ];
    }
    return [
      scopeStep(),
      {
        title: "Lösung erarbeiten und ausarbeiten",
        action_type: "generate_result",
        depends_on: [1],
        instructions: "Erstelle das vollständige, direkt nutzbare Ergebnis.",
        rationale: "Kompakter Weg ohne Zwischenanalyse.",
      },
    ];
  }

  if (variant === "thorough") {
    const balanced = buildStepTemplates(intent, "balanced");
    return [...balanced, verificationStep(balanced.length)];
  }

  if (variant === "parallel") {
    if (intent === "research") {
      return [
        scopeStep(),
        {
          title: "Quellen und Wissen auswerten",
          action_type: "analyze",
          depends_on: [1],
          instructions:
            "Werte die bereitgestellten Wissensquellen aus. Nenne Kernaussagen und Quellen.",
          parallel_group: "recherche",
          rationale: "Erster paralleler Recherchestrang.",
        },
        {
          title: "Gegenprüfung und Lückenanalyse",
          action_type: "analyze",
          depends_on: [1],
          instructions:
            "Prüfe die Rechercheergebnisse auf Widersprüche, fehlende Quellen und Risiken.",
          parallel_group: "recherche",
          rationale: "Zweiter paralleler Recherchestrang.",
        },
        {
          title: "Anforderungen und Zielgruppe prüfen",
          action_type: "analyze",
          depends_on: [1],
          instructions:
            "Prüfe, ob Zielgruppe, Anforderungen und Erfolgskriterien vollständig abgedeckt sind.",
          parallel_group: "recherche",
          rationale: "Dritter paralleler Prüfstrang.",
        },
        {
          title: "Rechercheergebnis ausarbeiten",
          action_type: "generate_result",
          depends_on: [2, 3, 4],
          instructions:
            "Fasse die Ergebnisse zu einem strukturierten Bericht mit Quellen und offenen Punkten zusammen.",
          rationale: "Führt die parallelen Stränge zu einem nutzbaren Ergebnis zusammen.",
        },
      ];
    }
    if (intent === "analysis") {
      return [
        scopeStep(),
        {
          title: "Daten und Fakten analysieren",
          action_type: "analyze",
          depends_on: [1],
          instructions:
            "Analysiere die verfügbaren Informationen systematisch. Trenne Befunde, Annahmen und Unsicherheiten.",
          parallel_group: "analyse",
          rationale: "Kernschritt der Analyse.",
        },
        {
          title: "Risiken und Gegenargumente prüfen",
          action_type: "analyze",
          depends_on: [1],
          instructions:
            "Prüfe Risiken, Gegenargumente und alternative Interpretationen.",
          parallel_group: "analyse",
          rationale: "Paralleler Prüfstrang.",
        },
        {
          title: "Alternativen bewerten",
          action_type: "analyze",
          depends_on: [1],
          instructions:
            "Vergleiche alternative Vorgehensweisen und bewerte Vor- und Nachteile.",
          parallel_group: "analyse",
          rationale: "Dritter paralleler Bewertungsstrang.",
        },
        {
          title: "Analyseergebnis ausarbeiten",
          action_type: "generate_result",
          depends_on: [2, 3, 4],
          instructions:
            "Erstelle ein nachvollziehbares Analyseergebnis mit Empfehlungen und nächsten Schritten.",
          rationale: "Führt die Analyse in ein entscheidungsfähiges Ergebnis.",
        },
      ];
    }
    if (intent === "text") {
      return [
        scopeStep(),
        {
          title: "Inhalt entwerfen",
          action_type: "generate_result",
          depends_on: [1],
          instructions:
            "Erstelle einen vollständigen Entwurf auf Basis des Ziels und der geklärten Rahmenbedingungen.",
          rationale: "Erzeugt den Entwurf für die parallele Prüfung.",
        },
        {
          title: "Stil und Vollständigkeit prüfen",
          action_type: "analyze",
          depends_on: [2],
          instructions:
            "Prüfe den Entwurf auf Vollständigkeit, Kohärenz und Tonalität.",
          parallel_group: "review",
          rationale: "Paralleler Prüfstrang.",
        },
        {
          title: "Fakten und Risiken prüfen",
          action_type: "analyze",
          depends_on: [2],
          instructions:
            "Prüfe den Entwurf auf fehlerhafte Annahmen, Risiken und unklare Aussagen.",
          parallel_group: "review",
          rationale: "Paralleler Prüfstrang.",
        },
        {
          title: "Finale Fassung erstellen",
          action_type: "generate_result",
          depends_on: [3, 4],
          instructions:
            "Überarbeite den Entwurf anhand der Prüfergebnisse und liefere die finale Fassung.",
          rationale: "Führt die Prüfstränge zusammen.",
        },
      ];
    }
    if (intent === "automation") {
      return [
        scopeStep(),
        {
          title: "Änderung vorbereiten",
          action_type: "analyze",
          depends_on: [1],
          instructions:
            "Beschreibe die geplante Änderung, ihre Auswirkungen und einen sicheren Ablaufplan.",
          rationale: "Bereitet die kontrollierte Ausführung vor.",
        },
        {
          title: "Risiken der Änderung prüfen",
          action_type: "analyze",
          depends_on: [1],
          instructions:
            "Prüfe Risiken, Rückwirkungen und Abbruchkriterien der geplanten Änderung.",
          parallel_group: "prüfung",
          rationale: "Läuft parallel zur Vorbereitung und schärft die Sicherheit.",
        },
        {
          title: "Änderung ausführen",
          action_type: "modify_data",
          depends_on: [2, 3],
          instructions:
            "Führe die vorbereitete Änderung am Missionskontext aus. Diese Aktion ist freigabepflichtig.",
          rationale: "Kritische Aktion – wird durch Action Control nur mit Freigabe ausgeführt.",
        },
        {
          title: "Ergebnis dokumentieren",
          action_type: "generate_result",
          depends_on: [4],
          instructions:
            "Dokumentiere die durchgeführte Änderung, das Ergebnis und mögliche Folgeaufgaben.",
          rationale: "Macht die Aktion nachvollziehbar.",
        },
      ];
    }
    return [
      scopeStep(),
      {
        title: "Lösung erarbeiten",
        action_type: "analyze",
        depends_on: [1],
        instructions:
          "Erarbeite eine konkrete Lösung für das Ziel und begründe die gewählte Vorgehensweise.",
        parallel_group: "analyse",
        rationale: "Erster paralleler Strang.",
      },
      {
        title: "Risiken und Alternativen prüfen",
        action_type: "analyze",
        depends_on: [1],
        instructions:
          "Prüfe Risiken, Alternativen und offene Annahmen für die Lösung.",
        parallel_group: "analyse",
        rationale: "Zweiter paralleler Strang.",
      },
      {
        title: "Ergebnis ausarbeiten",
        action_type: "generate_result",
        depends_on: [2, 3],
        instructions: "Erstelle das vollständige, direkt nutzbare Ergebnis.",
        rationale: "Führt die parallelen Stränge zusammen.",
      },
    ];
  }

  if (intent === "research") {
    return [
      scopeStep(),
      {
        title: "Quellen und Wissen auswerten",
        action_type: "analyze",
        depends_on: [1],
        instructions:
          "Werte die bereitgestellten Wissensquellen aus. Nenne Kernaussagen, Quellen und Lücken.",
        parallel_group: "recherche",
        rationale: "Nutzt vorhandenes Wissen und macht Quellen sichtbar.",
      },
      {
        title: "Gegenprüfung und Lückenanalyse",
        action_type: "analyze",
        depends_on: [1],
        instructions:
          "Prüfe die Rechercheergebnisse auf Widersprüche, fehlende Quellen und Risiken.",
        parallel_group: "recherche",
        rationale: "Läuft parallel zur Auswertung und erhöht die Belastbarkeit.",
      },
      {
        title: "Rechercheergebnis ausarbeiten",
        action_type: "generate_result",
        depends_on: [2, 3],
        instructions:
          "Fasse die Ergebnisse zu einem strukturierten Bericht mit Quellen und offenen Punkten zusammen.",
        rationale: "Führt die parallelen Stränge zu einem nutzbaren Ergebnis zusammen.",
      },
    ];
  }

  if (intent === "analysis") {
    return [
      scopeStep(),
      {
        title: "Daten und Fakten analysieren",
        action_type: "analyze",
        depends_on: [1],
        instructions:
          "Analysiere die verfügbaren Informationen systematisch. Trenne Befunde, Annahmen und Unsicherheiten.",
        parallel_group: "analyse",
        rationale: "Kernschritt der Analyse.",
      },
      {
        title: "Risiken und Gegenargumente prüfen",
        action_type: "analyze",
        depends_on: [1],
        instructions:
          "Prüfe Risiken, Gegenargumente und alternative Interpretationen.",
        parallel_group: "analyse",
        rationale: "Läuft parallel zur Hauptanalyse und schärft das Urteil.",
      },
      {
        title: "Analyseergebnis ausarbeiten",
        action_type: "generate_result",
        depends_on: [2, 3],
        instructions:
          "Erstelle ein nachvollziehbares Analyseergebnis mit Empfehlungen und nächsten Schritten.",
        rationale: "Führt die Analyse in ein entscheidungsfähiges Ergebnis.",
      },
    ];
  }

  if (intent === "text") {
    return [
      scopeStep(),
      {
        title: "Inhalt entwerfen",
        action_type: "generate_result",
        depends_on: [1],
        instructions:
          "Erstelle einen vollständigen Entwurf auf Basis des Ziels und der geklärten Rahmenbedingungen.",
        rationale: "Erzeugt den eigentlichen Textinhalt.",
      },
      {
        title: "Text prüfen und finalisieren",
        action_type: "analyze",
        depends_on: [2],
        instructions:
          "Prüfe den Entwurf auf Vollständigkeit, Tonalität und Fehler. Liefere die finale Fassung.",
        rationale: "Sichert Qualität vor dem Abschluss.",
      },
    ];
  }

  if (intent === "automation") {
    return [
      scopeStep(),
      {
        title: "Änderung vorbereiten",
        action_type: "analyze",
        depends_on: [1],
        instructions:
          "Beschreibe die geplante Änderung, ihre Auswirkungen und einen sicheren Ablaufplan.",
        rationale: "Bereitet die kontrollierte Ausführung vor.",
      },
      {
        title: "Änderung ausführen",
        action_type: "modify_data",
        depends_on: [2],
        instructions:
          "Führe die vorbereitete Änderung am Missionskontext aus. Diese Aktion ist freigabepflichtig.",
        rationale: "Kritische Aktion – wird durch Action Control nur mit Freigabe ausgeführt.",
      },
      {
        title: "Ergebnis dokumentieren",
        action_type: "generate_result",
        depends_on: [3],
        instructions:
          "Dokumentiere die durchgeführte Änderung, das Ergebnis und mögliche Folgeaufgaben.",
        rationale: "Macht die Aktion nachvollziehbar.",
      },
    ];
  }

  return [
    scopeStep(),
    {
      title: "Lösung erarbeiten",
      action_type: "analyze",
      depends_on: [1],
      instructions:
        "Erarbeite eine konkrete Lösung für das Ziel und begründe die gewählte Vorgehensweise.",
      rationale: "Erarbeitet den inhaltlichen Kern.",
    },
    {
      title: "Ergebnis ausarbeiten",
      action_type: "generate_result",
      depends_on: [2],
      instructions:
        "Erstelle das vollständige, direkt nutzbare Ergebnis.",
      rationale: "Erzeugt das finale Ergebnis.",
    },
  ];
}

function buildTaskSpecForRouting(
  input: PlannerInput,
  template: StepTemplate
): TaskSpec {
  return {
    missionId: "optimizer",
    stepId: null,
    goal: input.goal,
    taskType: input.taskType,
    actionType: template.action_type,
    stepTitle: template.title,
    instructions: template.instructions,
    inputContext: `${input.goal}\n${input.memoryContext ?? ""}\n${input.learningContext ?? ""}`,
    expectedOutput: "Strukturiertes Ergebnis",
    costMode: input.costMode,
    maxOutputTokens: 1400,
    preferredModelSlug: null,
    agentKey: AGENT_BY_ACTION[template.action_type] ?? null,
  };
}

function chooseStepModel(
  input: PlannerInput,
  template: StepTemplate
): {
  modelSlug: string | null;
  estimatedCostEur: number;
  requiresApproval: boolean;
  riskLevel: RiskLevel;
  blocked: boolean;
  note: string | null;
} {
  const policies = input.policies ?? [];
  const usesModelTool =
    template.action_type === "analyze" ||
    template.action_type === "plan" ||
    template.action_type === "select_model" ||
    template.action_type === "generate_result" ||
    template.action_type === "read_document" ||
    template.action_type === "web_search";

  let modelSlug: string | null = null;
  let estimatedCostEur = 0;
  let note: string | null = null;

  if (usesModelTool) {
    const route = routeModel({
      task: buildTaskSpecForRouting(input, template),
      costMode: input.costMode,
      requireEuOrZeroRetention: input.requireEuOrZeroRetention ?? false,
      policies,
      catalog: input.catalog,
      evidence: input.evidence,
    });

    if (route.selected) {
      modelSlug = route.selected.slug;
      estimatedCostEur = estimateMaxCostEur(route.selected, 2000, 1400);
    } else if (route.blocked) {
      note = route.reason;
    }
  }

  const evaluationInput = {
    actionType: template.action_type,
    costMode: input.costMode,
    estimatedCostEur,
    hasExplicitApproval: false,
    hasDocumentPermission: false,
    usesExternalModel: Boolean(modelSlug),
    policies,
  };
  let decision = applyMissionSafetyGuards(
    evaluationInput,
    evaluateActionPolicy(evaluationInput)
  );

  // Falls eine Policy den gewählten Schritt blockiert, auf ein kostenfreies Modell ausweichen.
  if (!decision.allowed && decision.blockedByPolicy && modelSlug) {
    const freeRoute = routeModel({
      task: buildTaskSpecForRouting(input, template),
      costMode: "free_only",
      requireEuOrZeroRetention: input.requireEuOrZeroRetention ?? false,
      policies,
      catalog: input.catalog,
      evidence: input.evidence,
    });
    if (freeRoute.selected) {
      modelSlug = freeRoute.selected.slug;
      estimatedCostEur = 0;
      const retryInput = {
        ...evaluationInput,
        estimatedCostEur: 0,
        usesExternalModel: true,
      };
      decision = applyMissionSafetyGuards(
        retryInput,
        evaluateActionPolicy(retryInput)
      );
    }
  }

  return {
    modelSlug,
    estimatedCostEur,
    requiresApproval: !decision.allowed && decision.requiresApproval,
    riskLevel: decision.riskLevel,
    blocked: !decision.allowed && decision.blockedByPolicy,
    note,
  };
}

export function generateRecommendation(input: PlannerInput): OptimizerRecommendation {
  const intent = detectIntent(input.goal, input.taskType);
  const planVariant: PlanVariant = input.planVariant ?? "balanced";
  const templates = buildStepTemplates(intent, planVariant);
  const notes: string[] = [];
  if (planVariant !== "balanced") {
    notes.push(`Planvariante aus der Learning Engine: ${planVariant}.`);
  }

  const steps: RecommendedStep[] = templates.map((template, index) => {
    const stepOrder = index + 1;
    const selection = chooseStepModel(input, template);
    if (selection.note) notes.push(selection.note);
    if (selection.blocked) {
      notes.push(
        `Schritt ${stepOrder} ("${template.title}") wird durch eine aktive Regel blockiert.`
      );
    }

    return {
      step_order: stepOrder,
      title: template.title,
      action_type: template.action_type,
      model_slug: selection.modelSlug,
      estimated_cost_eur: selection.estimatedCostEur,
      requires_document_permission: false,
      input_json: {
        instructions: template.instructions,
        depends_on: template.depends_on,
        plan_variant: planVariant,
        ...(template.parallel_group ? { parallel_group: template.parallel_group } : {}),
      },
      rationale: template.rationale,
      risk_level: selection.riskLevel,
      agent_key: AGENT_BY_ACTION[template.action_type] ?? null,
      requires_approval: selection.requiresApproval,
    };
  });

  const estimatedCost = steps.reduce((sum, step) => sum + step.estimated_cost_eur, 0);
  const requiresApproval = steps.some((step) => step.requires_approval);

  const alternativeFast: PlanAlternative = {
    key: "fast",
    name: "Schnellweg",
    description: "Fasst Analyse und Ergebnis zu weniger Schritten zusammen.",
    estimated_cost_eur: estimatedCost,
    step_count: Math.max(1, steps.length - 1),
    tradeoff: "Schneller, aber weniger Prüfung und geringere Nachvollziehbarkeit.",
  };

  const alternativeThorough: PlanAlternative = {
    key: "thorough",
    name: "Gründlich",
    description: "Ergänzt einen zusätzlichen Prüfschritt vor dem Abschluss.",
    estimated_cost_eur: estimatedCost,
    step_count: steps.length + 1,
    tradeoff: "Höhere Qualität und Absicherung, dafür ein Schritt mehr.",
  };

  const intentLabels: Record<Intent, string> = {
    research: "Recherche",
    analysis: "Analyse",
    text: "Texterstellung",
    automation: "Automatisierung",
    general: "Allgemeine Aufgabe",
  };

  return {
    detected_intent: intentLabels[intent],
    summary: `Erkannt als ${intentLabels[intent]}. ${steps.length} Schritte mit Abhängigkeiten${steps.some((step) => step.input_json.parallel_group) ? " und parallelen Strängen" : ""}.`,
    recommended_path: planVariant,
    plan_variant: planVariant,
    steps,
    alternatives: [alternativeFast, alternativeThorough],
    estimated_cost_eur: estimatedCost,
    requires_approval: requiresApproval,
    notes: Array.from(new Set(notes)),
  };
}
