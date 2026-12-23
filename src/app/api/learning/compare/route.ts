import { z } from "zod";
import { getAdminClient, getAuth, jsonError } from "@/lib/server/core";
import {
  checkRateLimit,
  mutationRateLimit,
  readJsonBody,
} from "@/lib/server/route-utils";
import { compareStrategiesAndStore } from "@/lib/learning/service";

const compareSchema = z.object({
  task_class: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/),
  complexity: z.enum(["low", "medium", "high"]),
  intent: z.enum(["research", "analysis", "text", "automation", "general"]),
  baseline_strategy_key: z.string().trim().min(8).max(120),
  candidate_strategy_key: z.string().trim().min(8).max(120),
});

export async function POST(request: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const rateResponse = await checkRateLimit(mutationRateLimit, auth.user.id);
  if (rateResponse) return rateResponse;

  const admin = getAdminClient();
  if (!admin) {
    return jsonError("Learning Engine ist derzeit nicht verfügbar.", 503);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = compareSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Bitte prüfe die Vergleichseingaben.", 400);
  }

  const result = await compareStrategiesAndStore({
    admin,
    userId: auth.user.id,
    group: {
      task_class: parsed.data.task_class,
      complexity: parsed.data.complexity,
      intent: parsed.data.intent,
    },
    baselineStrategyKey: parsed.data.baseline_strategy_key,
    candidateStrategyKey: parsed.data.candidate_strategy_key,
  });

  if (!result.ok) {
    return jsonError(result.error ?? "Vergleich fehlgeschlagen.", 500);
  }

  return Response.json({
    comparison: result.comparison,
    candidate: result.candidate,
    insight: result.insight,
    decision: result.decision,
    safety: {
      evidence_level: "measured",
      data_origin: "real",
      note: "Vergleich ausschließlich realer Missions-Outcomes bei identischer Aufgabenklasse, Komplexität und identischem Intent; keine synthetischen Daten.",
    },
  });
}
