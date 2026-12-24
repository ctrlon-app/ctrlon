import { z } from "zod";
import { ACTION_TYPES, COST_MODES } from "@/lib/missions/types";
import { policyConfigSchema } from "@/lib/missions/schemas";

// ---------------------------------------------------------------------------
// Agenten
// ---------------------------------------------------------------------------
export const AGENT_KEY_REGEX = /^[a-z0-9][a-z0-9_-]{0,79}$/;

const agentPermissionsSchema = z
  .object({
    canUseTools: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
    requiresApprovalFor: z.array(z.enum(ACTION_TYPES)).max(20).optional(),
  })
  .strict();

const agentBaseSchema = z.object({
  name: z.string().trim().min(1).max(160),
  role: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(2000).optional(),
  system_prompt: z.string().trim().min(10).max(8000),
  capabilities: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  preferred_model_slug: z.string().trim().min(1).max(200).nullable().optional(),
  permissions_json: agentPermissionsSchema.optional(),
  is_active: z.boolean().optional(),
});

export const createAgentSchema = agentBaseSchema.extend({
  key: z.string().trim().min(1).max(80).regex(AGENT_KEY_REGEX, {
    message:
      "Schlüssel darf nur Kleinbuchstaben, Zahlen, Bindestriche und Unterstriche enthalten.",
  }),
  role: z.string().trim().min(1).max(80).optional().default("custom"),
  description: z.string().trim().max(2000).optional().default(""),
  capabilities: z
    .array(z.string().trim().min(1).max(80))
    .max(20)
    .optional()
    .default([]),
  permissions_json: agentPermissionsSchema.optional().default({}),
  is_active: z.boolean().optional().default(true),
});

export const updateAgentSchema = agentBaseSchema.partial();

// ---------------------------------------------------------------------------
// Wissen
// ---------------------------------------------------------------------------
export const KNOWLEDGE_KINDS = ["document", "note", "source"] as const;
export type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number];

const sourceUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine((value) => /^https?:\/\/\S+$/i.test(value), {
    message: "Quell-URL muss mit http:// oder https:// beginnen.",
  });

const knowledgeBaseSchema = z.object({
  kind: z.enum(KNOWLEDGE_KINDS),
  title: z.string().trim().min(1).max(240),
  content: z.string().trim().min(1).max(100000),
  source_url: sourceUrlSchema.nullable().optional(),
  tags: z
    .array(z.string().trim().min(1).max(40))
    .max(20)
    .optional(),
  mission_id: z.string().uuid().nullable().optional(),
});

export const createKnowledgeSchema = knowledgeBaseSchema.extend({
  kind: z.enum(KNOWLEDGE_KINDS).optional().default("note"),
  tags: z
    .array(z.string().trim().min(1).max(40))
    .max(20)
    .optional()
    .default([]),
});

export const updateKnowledgeSchema = knowledgeBaseSchema
  .partial()
  .extend({ is_active: z.boolean().optional() });

// ---------------------------------------------------------------------------
// Mission Memory (Korrekturen)
// ---------------------------------------------------------------------------
export const updateMemorySchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    confidence: z.number().min(0).max(1).optional(),
    is_active: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.confidence !== undefined ||
      value.is_active !== undefined,
    { message: "Keine Änderungen angegeben." }
  );

// ---------------------------------------------------------------------------
// Auswertung
// ---------------------------------------------------------------------------
export const evaluateMissionSchema = z.object({
  user_rating: z.number().int().min(1).max(5).nullable().optional(),
  correction_notes: z.string().trim().max(4000).nullable().optional(),
});

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
const nullableTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value === "" ? null : value));

export const updateProfileSchema = z.object({
  display_name: nullableTrimmed(120),
  company: nullableTrimmed(160),
  locale: z.string().trim().min(2).max(10).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  autonomy_level: z.enum(["assisted", "controlled", "extended"]).optional(),
});

// ---------------------------------------------------------------------------
// Policies
// ---------------------------------------------------------------------------
export const POLICY_RULE_TYPES = ["privacy", "cost", "approval", "source"] as const;
export type PolicyRuleTypeInput = (typeof POLICY_RULE_TYPES)[number];

export const createPolicySchema = z.object({
  rule_type: z.enum(POLICY_RULE_TYPES),
  name: z.string().trim().min(1).max(160),
  config_json: policyConfigSchema,
  is_active: z.boolean().optional().default(true),
});

export const updatePolicySchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  config_json: policyConfigSchema.optional(),
  is_active: z.boolean().optional(),
});


// ---------------------------------------------------------------------------
// Mission Templates
// ---------------------------------------------------------------------------
const templateStepSchema = z
  .object({
    title: z.string().trim().min(1).max(240),
    action_type: z.enum(ACTION_TYPES).optional().default("analyze"),
    instructions: z.string().trim().max(4000).optional().default(""),
    model_slug: z.string().trim().min(1).max(200).nullable().optional(),
    estimated_cost_eur: z.number().min(0).max(10000).optional().default(0),
    requires_document_permission: z.boolean().optional().default(false),
  })
  .strict();

export const createTemplateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).optional().default(""),
  task_type: z.string().trim().min(1).max(80).optional().default("general"),
  goal_template: z.string().trim().min(3).max(4000),
  cost_mode: z.enum(COST_MODES).optional().default("free_only"),
  steps: z.array(templateStepSchema).max(30).optional().default([]),
  source_mission_id: z.string().uuid().nullable().optional(),
});

export const updateTemplateSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(2000).optional(),
  task_type: z.string().trim().min(1).max(80).optional(),
  goal_template: z.string().trim().min(3).max(4000).optional(),
  cost_mode: z.enum(COST_MODES).optional(),
  steps: z.array(templateStepSchema).max(30).optional(),
  is_active: z.boolean().optional(),
});

export const applyTemplateSchema = z.object({
  goal: z.string().trim().min(3).max(4000).optional(),
});

export const templateStepListSchema = z.array(templateStepSchema).max(30).default([]);

// ---------------------------------------------------------------------------
// Feedback, Benachrichtigungen, Organisationen, Konto
// ---------------------------------------------------------------------------
export const missionFeedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  notes: z.string().trim().max(4000).nullable().optional(),
});

export const notificationPatchSchema = z.object({
  id: z.string().uuid().optional(),
});

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(160),
});

export const deleteAccountSchema = z.object({
  confirm: z.literal("DELETE"),
});
