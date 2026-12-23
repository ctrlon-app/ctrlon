import type { ActionType } from "../missions/types.ts";
import { isFreeModel } from "./pricing.ts";
import type {
  ModelEvidence,
  ModelInfo,
  ModelRouteResult,
  RouteRequest,
  TaskSpec,
} from "./types.ts";

const ACTION_TASK_HINTS: Record<ActionType, string[]> = {
  analyze: ["analysis", "analyse", "analyze"],
  plan: ["planning", "plan"],
  select_model: ["planning", "select_model", "architecture"],
  read_document: ["research", "recherche", "read_document"],
  generate_result: ["generate_result", "writing", "text", "general"],
  web_search: ["research", "recherche", "web_search"],
  modify_data: ["automation", "automatisierung"],
  send_email: ["text", "automation"],
  paid_service: ["general"],
  enable_integration: ["automation", "architecture"],
};

function collectTaskKeywords(task: TaskSpec): string[] {
  const keywords = new Set<string>();
  keywords.add(task.taskType.toLowerCase());
  keywords.add(task.actionType.toLowerCase());
  for (const hint of ACTION_TASK_HINTS[task.actionType] ?? []) {
    keywords.add(hint);
  }
  return Array.from(keywords);
}

function evidenceScore(
  evidence: ModelEvidence[] | undefined,
  modelSlug: string,
  taskType: string
): { bonus: number; hasEvidence: boolean } {
  if (!evidence || evidence.length === 0) return { bonus: 0, hasEvidence: false };
  const relevant = evidence.filter(
    (item) =>
      item.modelSlug === modelSlug &&
      (item.taskType === taskType || item.taskType === "*")
  );
  if (relevant.length === 0) return { bonus: 0, hasEvidence: false };

  let best = 0;
  let hasEvidence = false;
  for (const item of relevant) {
    if (item.verifiedRuns <= 0 && item.qualityScore === null && item.reliabilityScore === null) {
      continue;
    }
    hasEvidence = true;
    const quality = item.qualityScore ?? 0.5;
    const reliability = item.reliabilityScore ?? 0.5;
    const runBoost = Math.min(item.verifiedRuns, 20) / 100;
    const score = quality * 0.3 + reliability * 0.15 + runBoost;
    if (score > best) best = score;
  }
  return { bonus: best, hasEvidence };
}

function eligibility(
  model: ModelInfo,
  request: RouteRequest
): { eligible: boolean; requiresApproval: boolean; reason?: string } {
  if (!model.isAvailable) {
    return { eligible: false, requiresApproval: false, reason: "Modell ist nicht verfügbar." };
  }

  const free = isFreeModel(model);

  if (request.costMode === "free_only") {
    if (!free) {
      return {
        eligible: false,
        requiresApproval: false,
        reason: "Im Modus free_only sind nur kostenfreie Modelle erlaubt.",
      };
    }
  } else if (request.costMode === "byok_only") {
    if (!free && model.billingMode === "paid") {
      return {
        eligible: false,
        requiresApproval: false,
        reason: "Im Modus byok_only sind keine kostenpflichtigen Fremdmodelle erlaubt.",
      };
    }
  }

  const paid = !free || model.billingMode === "paid";
  const needsApproval =
    paid && request.costMode === "user_approved_paid" && !request.hasExplicitApproval;

  if (request.requireEuOrZeroRetention && model.privacyTier === "standard") {
    return {
      eligible: true,
      requiresApproval: true,
      reason: "Externes Modell unter EU-/Zero-Retention-Anforderung benötigt Freigabe.",
    };
  }

  return { eligible: true, requiresApproval: needsApproval };
}

function scoreModel(
  model: ModelInfo,
  request: RouteRequest,
  keywords: string[],
  evidence: ModelEvidence[] | undefined
): number {
  let score = model.qualityScore * 100;

  const strengths = model.strengths.map((item) => item.toLowerCase());
  let matchCount = 0;
  for (const keyword of keywords) {
    if (strengths.includes(keyword)) matchCount += 1;
  }
  score += Math.min(matchCount, 3) * 18;

  const { bonus } = evidenceScore(evidence, model.slug, request.task.taskType);
  score += bonus * 100;

  if (request.task.preferredModelSlug === model.slug) {
    score += 25;
  }

  if (request.requireEuOrZeroRetention && model.privacyTier !== "standard") {
    score += 20;
  }

  // Kosten- und Latenzstrafe (nur relevant, wenn mehrere Modelle verfügbar sind).
  const cost = model.costInputPer1mEur + model.costOutputPer1mEur;
  score -= Math.min(cost, 10) * 0.8;
  if (model.avgLatencyMs) {
    score -= Math.min(model.avgLatencyMs, 60000) / 6000;
  }

  return score;
}

export function routeModel(request: RouteRequest): ModelRouteResult {
  const candidates = request.catalog.filter((model) => model.isAvailable);
  const eligible: Array<{
    model: ModelInfo;
    score: number;
    requiresApproval: boolean;
  }> = [];

  for (const model of candidates) {
    const check = eligibility(model, request);
    if (!check.eligible) continue;
    eligible.push({
      model,
      score: scoreModel(model, request, collectTaskKeywords(request.task), request.evidence),
      requiresApproval: check.requiresApproval,
    });
  }

  if (eligible.length === 0) {
    const anyPaid = candidates.some((model) => !isFreeModel(model));
    const reason =
      request.costMode === "free_only" && anyPaid
        ? "Im Modus free_only ist kein passendes kostenfreies Modell verbunden. Bitte verbinde einen kostenfreien Provider (z. B. APInex) oder ändere den Kostenmodus bewusst."
        : "Kein passendes Modell ist verbunden oder verfügbar. Bitte prüfe die Provider-Verbindungen.";

    return {
      selected: null,
      alternatives: [],
      reason,
      blocked: true,
      requiresApproval: false,
      candidateCount: candidates.length,
    };
  }

  eligible.sort((a, b) => b.score - a.score);
  const best = eligible[0];
  const alternatives = eligible.slice(1, 4).map((item) => item.model);

  const approvalSuffix = best.requiresApproval
    ? " Für dieses Modell ist eine ausdrückliche Freigabe erforderlich."
    : "";
  const reason = `${best.model.displayName} (${best.model.provider}) passt am besten zu "${request.task.taskType}" im Kostenmodus ${request.costMode}.${approvalSuffix}`;

  return {
    selected: best.model,
    alternatives,
    reason,
    blocked: false,
    requiresApproval: best.requiresApproval,
    candidateCount: candidates.length,
  };
}
