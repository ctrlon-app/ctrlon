import { z } from "zod";
import { ACTION_TYPES, COST_MODES } from "./types";

const MAX_INPUT_JSON_CHARS = 20000;

export const missionIdSchema = z.string().uuid();

const inputJsonSchema = z
  .record(z.string(), z.unknown())
  .refine(
    (value) => {
      try {
        return JSON.stringify(value).length <= MAX_INPUT_JSON_CHARS;
      } catch {
        return false;
      }
    },
    { message: "input_json ist zu groß." }
  );

export const createMissionSchema = z.object({
  goal: z.string().trim().min(3).max(4000),
  task_type: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional()
    .default("general"),
  cost_mode: z.enum(COST_MODES).optional().default("free_only"),
});

export const planStepInputSchema = z.object({
  step_order: z.number().int().min(1).max(100),
  title: z.string().trim().min(1).max(240),
  action_type: z.enum(ACTION_TYPES),
  model_slug: z.string().trim().min(1).max(200).nullable().optional(),
  capability_id: z.string().uuid().nullable().optional(),
  estimated_cost_eur: z.number().min(0).max(10000).optional().default(0),
  requires_document_permission: z.boolean().optional().default(false),
  input_json: inputJsonSchema.optional().default({}),
});

export const savePlanSchema = z
  .object({
    steps: z.array(planStepInputSchema).min(1).max(50),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<number>();
    data.steps.forEach((step, index) => {
      if (seen.has(step.step_order)) {
        ctx.addIssue({
          code: "custom",
          message: "step_order muss eindeutig sein.",
          path: ["steps", index, "step_order"],
        });
      }
      seen.add(step.step_order);
    });
  });

export const approvalDecisionSchema = z.object({
  decision: z.enum(["approved", "denied"]),
});

export const missionTransitionSchema = z.object({
  status: z.enum(["paused", "running", "cancelled"]),
});

export const policyConfigSchema = z.object({
  requireEuOrZeroRetention: z.boolean().optional(),
  requireApprovalForActions: z.array(z.enum(ACTION_TYPES)).max(20).optional(),
  maxCostEurPerMission: z.number().nonnegative().optional(),
  maxCostEurPerStep: z.number().nonnegative().optional(),
  allowExternalWebSearch: z.boolean().optional(),
  allowDocumentAnalysis: z.boolean().optional(),
  requireSources: z.boolean().optional(),
});

export const policyRowSchema = z.object({
  id: z.string(),
  rule_type: z.enum(["privacy", "cost", "approval", "source"]),
  name: z.string(),
  is_active: z.boolean(),
  config_json: z.unknown(),
});
