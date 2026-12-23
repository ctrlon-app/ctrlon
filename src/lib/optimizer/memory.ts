export interface MemoryDraftInput {
  goal: string;
  taskType: string;
  costMode: string;
  steps: Array<{
    step_order: number;
    title: string;
    action_type: string;
    input_json?: Record<string, unknown> | null;
  }>;
  passedChecks: boolean;
  qualityScore: number;
  sourceMissionId: string;
}

export interface MemoryDraft {
  title: string;
  taskType: string;
  planTemplateJson: {
    steps: Array<{
      step_order: number;
      title: string;
      action_type: string;
      depends_on: number[];
    }>;
  };
  preferencesJson: Record<string, unknown>;
  confidence: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function parseDependsOn(inputJson: Record<string, unknown> | null | undefined): number[] {
  if (!inputJson) return [];
  const raw = inputJson.depends_on;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is number => typeof item === "number" && Number.isInteger(item) && item >= 1
  );
}

export function buildMemoryDraft(input: MemoryDraftInput): MemoryDraft {
  const title =
    input.goal.trim().length > 120
      ? `${input.goal.trim().slice(0, 117)}…`
      : input.goal.trim();

  const confidence = clamp01(
    0.3 +
      (input.passedChecks ? 0.35 : 0.1) +
      clamp01(input.qualityScore) * 0.25
  );

  return {
    title: title.length > 0 ? title : "Unbenannte Mission",
    taskType: input.taskType,
    planTemplateJson: {
      steps: [...input.steps]
        .sort((a, b) => a.step_order - b.step_order)
        .map((step) => ({
          step_order: step.step_order,
          title: step.title,
          action_type: step.action_type,
          depends_on: parseDependsOn(step.input_json),
        })),
    },
    preferencesJson: {
      cost_mode: input.costMode,
      successful: input.passedChecks,
      quality_score: clamp01(input.qualityScore),
      source_mission_id: input.sourceMissionId,
      learned_at: new Date().toISOString(),
    },
    confidence,
  };
}

const STOP_WORDS = new Set([
  "der",
  "die",
  "das",
  "den",
  "dem",
  "des",
  "und",
  "oder",
  "aber",
  "mit",
  "für",
  "von",
  "auf",
  "aus",
  "bei",
  "nach",
  "über",
  "unter",
  "eine",
  "einen",
  "einem",
  "einer",
  "eines",
  "ist",
  "sind",
  "war",
  "werden",
  "wird",
  "nicht",
  "auch",
  "als",
  "wie",
  "ich",
  "wir",
  "du",
  "dein",
  "deine",
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
]);

export function tokenize(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9äöüß]+/i)
        .map((token) => token.trim())
        .filter((token) => token.length >= 3 && !STOP_WORDS.has(token))
    )
  );
}

export interface MemoryLike {
  id: string;
  title: string;
  task_type: string;
  version: number;
  plan_template_json: Record<string, unknown>;
  preferences_json: Record<string, unknown>;
  confidence: number | string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ScoredMemory {
  memory: MemoryLike;
  score: number;
  matchedTokens: string[];
}

export function scoreMemoryRelevance(
  memory: MemoryLike,
  queryTokens: string[],
  taskType: string,
  nowMs: number = Date.now()
): { score: number; matchedTokens: string[] } {
  const titleTokens = tokenize(memory.title);
  const planText = JSON.stringify(memory.plan_template_json ?? {});
  const planTokens = tokenize(planText);
  const matched = queryTokens.filter(
    (token) => titleTokens.includes(token) || planTokens.includes(token)
  );

  let score = matched.length * 2;
  if (memory.task_type.toLowerCase() === taskType.toLowerCase()) score += 2;

  const confidence = Number(memory.confidence);
  if (Number.isFinite(confidence)) score += Math.min(Math.max(confidence, 0), 1) * 1.5;

  const updatedMs = new Date(memory.updated_at).getTime();
  if (Number.isFinite(updatedMs)) {
    const ageDays = Math.max(0, (nowMs - updatedMs) / (1000 * 60 * 60 * 24));
    score += Math.max(0, 1 - ageDays / 90);
  }

  return { score, matchedTokens: matched };
}

export function selectRelevantMemories(
  memories: MemoryLike[],
  options: {
    query: string;
    taskType: string;
    limit?: number;
    nowMs?: number;
  }
): ScoredMemory[] {
  const queryTokens = tokenize(options.query);
  const nowMs = options.nowMs ?? Date.now();
  const limit = options.limit ?? 5;

  return memories
    .filter((memory) => memory.is_active)
    .map((memory) => {
      const { score, matchedTokens } = scoreMemoryRelevance(
        memory,
        queryTokens,
        options.taskType,
        nowMs
      );
      return { memory, score, matchedTokens };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function buildMemoryContext(
  memories: Array<MemoryLike | ScoredMemory>,
  maxChars: number = 2000
): string {
  const parts: string[] = [];
  for (const item of memories) {
    const memory = "memory" in item ? item.memory : item;
    const steps = Array.isArray(
      (memory.plan_template_json as { steps?: unknown }).steps
    )
      ? ((memory.plan_template_json as { steps: Array<{ title?: string }> }).steps)
          .map((step) => step.title)
          .filter((title): title is string => typeof title === "string")
      : [];
    parts.push(
      `Erfahrung "${memory.title}" (Aufgabentyp ${memory.task_type}, Version ${memory.version}): Schritte: ${steps.join(" → ") || "keine"}`
    );
  }
  const joined = parts.join("\n");
  return joined.length > maxChars ? `${joined.slice(0, maxChars - 1)}…` : joined;
}
