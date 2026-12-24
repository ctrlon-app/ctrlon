import { detectIntent } from "../optimizer/planner.ts";
import { hashObject } from "./hash.ts";
import {
  LEDGER_VARIANTS,
  PLAN_VARIANTS,
  type LedgerVariant,
  type LearningComparisonGroup,
  type PlanVariant,
} from "./types.ts";

export type LearningComplexity = "low" | "medium" | "high";

export interface StrategyStepLike {
  step_order: number;
  action_type: string;
  input_json?: Record<string, unknown> | null;
  output_json?: Record<string, unknown> | null;
  model_slug?: string | null;
}

export interface StrategyDescriptor {
  taskType: string;
  taskClass: string;
  complexity: LearningComplexity;
  intent: string;
  strategyKey: string;
  structureKey: string;
  variant: LedgerVariant;
  label: string;
  parallel: boolean;
  stepCount: number;
  actions: string[];
  models: string[];
  agents: string[];
  tools: string[];
  candidateId: string | null;
  definition: {
    execution_mode: "direct" | "sequential" | "parallel";
    parallel: boolean;
    step_count: number;
    steps: Array<{
      step_order: number;
      action_type: string;
      depends_on: number[];
      parallel_group: string | null;
    }>;
    autonomy_level: string;
    variant: LedgerVariant;
    tool_keys: string[];
    model_slugs: string[];
    agent_keys: string[];
  };
}

const TOOL_BY_ACTION: Record<string, string> = {
  analyze: "model_generate",
  plan: "model_generate",
  select_model: "model_generate",
  generate_result: "model_generate",
  read_document: "knowledge_search",
  web_search: "web_search",
  modify_data: "mission_context_update",
  send_email: "email_send",
  paid_service: "paid_service",
  enable_integration: "integration_enable",
};

export function normalizeTaskClass(taskType: string): string {
  const normalized = taskType.trim().toLowerCase().replace(/\s+/g, "_").slice(0, 80);
  return normalized.length > 0 ? normalized : "general";
}

/**
 * Komplexität wird bewusst nur aus der Zielbeschreibung abgeleitet und nicht
 * aus dem späteren Plan. So kann die Learning Engine bereits vor der
 * Planerstellung eine passende Kandidatenstrategie auswählen, und Ledger,
 * Experiment sowie Planung verwenden konsistente Gruppen.
 */
export function deriveComplexity(goal: string): LearningComplexity {
  const length = goal.trim().length;
  if (length < 140) return "low";
  if (length < 420) return "medium";
  return "high";
}

export function deriveComparisonGroup(
  taskType: string,
  goal: string
): LearningComparisonGroup {
  return {
    task_class: normalizeTaskClass(taskType),
    complexity: deriveComplexity(goal),
    intent: detectIntent(goal, taskType),
  };
}

function parseDependsOn(inputJson: Record<string, unknown> | null | undefined): number[] {
  if (!inputJson || !Array.isArray(inputJson.depends_on)) return [];
  return Array.from(
    new Set(
      inputJson.depends_on.filter(
        (item): item is number =>
          typeof item === "number" && Number.isInteger(item) && item >= 1
      )
    )
  ).sort((a, b) => a - b);
}

function parseParallelGroup(inputJson: Record<string, unknown> | null | undefined): string | null {
  return inputJson && typeof inputJson.parallel_group === "string" && inputJson.parallel_group.trim().length > 0
    ? inputJson.parallel_group.trim().slice(0, 80)
    : null;
}

function parseVariant(inputJson: Record<string, unknown> | null | undefined): PlanVariant | null {
  const raw = inputJson?.plan_variant;
  return typeof raw === "string" && (PLAN_VARIANTS as readonly string[]).includes(raw)
    ? (raw as PlanVariant)
    : null;
}

export function extractCandidateIdFromSteps(steps: StrategyStepLike[]): string | null {
  for (const step of steps) {
    const raw = step.input_json?.learning_candidate_id;
    if (typeof raw === "string" && raw.length >= 8) return raw;
  }
  return null;
}

export function buildStrategyDescriptor(input: {
  taskType: string;
  goal: string;
  steps: StrategyStepLike[];
  autonomyLevel?: string;
  candidateId?: string | null;
}): StrategyDescriptor {
  const autonomyLevel = input.autonomyLevel ?? "controlled";
  const sorted = [...input.steps].sort((a, b) => a.step_order - b.step_order);

  const variants = new Set<PlanVariant>();
  for (const step of sorted) {
    const variant = parseVariant(step.input_json);
    if (variant) variants.add(variant);
  }
  const variant: LedgerVariant =
    variants.size === 1 ? (Array.from(variants)[0] as PlanVariant) : "custom";
  if (!(LEDGER_VARIANTS as readonly string[]).includes(variant)) {
    // defensive; variant ist bereits auf gültige Werte begrenzt
  }

  const normalizedSteps = sorted.map((step) => ({
    step_order: step.step_order,
    action_type: step.action_type,
    depends_on: parseDependsOn(step.input_json),
    parallel_group: parseParallelGroup(step.input_json),
    model_slug: step.model_slug ?? null,
    agent_key:
      typeof step.input_json?.agent_key === "string"
        ? step.input_json.agent_key
        : typeof step.output_json?.agent_key === "string"
          ? (step.output_json.agent_key as string)
          : null,
  }));

  const parallel = normalizedSteps.some((step) => step.parallel_group !== null);
  const actions = normalizedSteps.map((step) => step.action_type);
  const toolKeys = Array.from(
    new Set(actions.map((action) => TOOL_BY_ACTION[action] ?? `tool:${action}`))
  ).sort();
  const models = Array.from(
    new Set(
      normalizedSteps
        .map((step) => step.model_slug)
        .filter((slug): slug is string => typeof slug === "string" && slug.length > 0)
    )
  ).sort();
  const agents = Array.from(
    new Set(
      normalizedSteps
        .map((step) => step.agent_key)
        .filter((key): key is string => typeof key === "string" && key.length > 0)
    )
  ).sort();

  const executionMode: "direct" | "sequential" | "parallel" =
    normalizedSteps.length <= 1 ? "direct" : parallel ? "parallel" : "sequential";

  const structurePayload = {
    execution_mode: executionMode,
    parallel,
    step_count: normalizedSteps.length,
    steps: normalizedSteps.map((step) => ({
      step_order: step.step_order,
      action_type: step.action_type,
      depends_on: step.depends_on,
      parallel_group: step.parallel_group,
    })),
    autonomy_level: autonomyLevel,
    variant,
    tool_keys: toolKeys,
  };

  const structureKey = `st_${hashObject(structurePayload)}`;
  const strategyKey = `sg_${hashObject({
    structure_key: structureKey,
    model_slugs: models,
    agent_keys: agents,
  })}`;

  const labelParts = [
    variant === "custom" ? "manuell" : variant,
    actions.length > 0 ? actions.join(" → ") : "ohne Schritte",
    models.length > 0 ? models.join(", ") : "ohne Modell",
  ];
  const label = labelParts.join(" · ").slice(0, 200);

  return {
    taskType: input.taskType,
    taskClass: normalizeTaskClass(input.taskType),
    complexity: deriveComplexity(input.goal),
    intent: detectIntent(input.goal, input.taskType),
    strategyKey,
    structureKey,
    variant,
    label,
    parallel,
    stepCount: normalizedSteps.length,
    actions,
    models,
    agents,
    tools: toolKeys,
    candidateId: input.candidateId ?? extractCandidateIdFromSteps(sorted),
    definition: {
      ...structurePayload,
      model_slugs: models,
      agent_keys: agents,
    },
  };
}

export function describeRecommendedSteps(
  steps: Array<{
    step_order: number;
    action_type: string;
    model_slug: string | null;
    input_json: Record<string, unknown>;
  }>
): StrategyStepLike[] {
  return steps.map((step) => ({
    step_order: step.step_order,
    action_type: step.action_type,
    input_json: step.input_json,
    model_slug: step.model_slug,
    output_json: null,
  }));
}
