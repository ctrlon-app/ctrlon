import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { AIProviderError, createFreeOpenRouterCompletion, getVerifiedFreeChatModel } from "@/lib/ai/openrouter";

const planSchema = z.object({
  successCriteria: z.array(z.string().trim().min(1).max(400)).min(2).max(6),
  steps: z.array(z.object({
    kind: z.enum(["research", "analysis", "draft"]).default("research"),
    title: z.string().trim().min(1).max(180),
    description: z.string().trim().min(1).max(1200),
    expectedOutput: z.string().trim().min(1).max(600),
    verification: z.string().trim().min(1).max(600),
  })).min(3).max(8),
});

function parseModelJson(content: string): unknown {
  const trimmed = content.trim();
  const withoutFence = trimmed.replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "");
  const first = withoutFence.indexOf("{");
  const last = withoutFence.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("Das Modell hat keinen gültigen JSON-Plan geliefert.");
  return JSON.parse(withoutFence.slice(first, last + 1));
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const { id } = await context.params;
  const { data: mission, error: missionError } = await supabase
    .from("missions")
    .select("id,title,goal,status,input_context")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (missionError || !mission) return NextResponse.json({ error: "Mission nicht gefunden." }, { status: 404 });
  if (mission.status !== "draft") {
    return NextResponse.json({ error: "Nur Missionen im Entwurfsstatus können geplant werden." }, { status: 409 });
  }

  const { count, error: stepsReadError } = await supabase
    .from("mission_steps")
    .select("id", { count: "exact", head: true })
    .eq("mission_id", mission.id);
  if (stepsReadError) return NextResponse.json({ error: "Vorhandene Arbeitsschritte konnten nicht geprüft werden." }, { status: 500 });
  if ((count ?? 0) > 0) {
    return NextResponse.json({
      error: "Diese Mission enthält bereits Arbeitsschritte. Bestehende Schritte werden nicht automatisch überschrieben.",
      code: "mission_steps_already_exist",
    }, { status: 409 });
  }

  try {
    const currentDate = new Date().toISOString().slice(0, 10);
    const freeModel = await getVerifiedFreeChatModel();

    const completion = await createFreeOpenRouterCompletion({
      preferredModel: freeModel.id,
      maxTokens: 2200,
      reasoningEffort: "low",
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { AIProviderError, createFreeOpenRouterCompletion, getVerifiedFreeChatModel } from "@/lib/ai/openrouter";

const planSchema = z.object({
  successCriteria: z.array(z.string().trim().min(1).max(400)).min(2).max(6),
  steps: z.array(z.object({
    kind: z.enum(["research", "analysis", "draft"]).default("research"),
    title: z.string().trim().min(1).max(180),
    description: z.string().trim().min(1).max(1200),
    expectedOutput: z.string().trim().min(1).max(600),
    verification: z.string().trim().min(1).max(600),
  })).min(3).max(8),
});

function parseModelJson(content: string): unknown {
  const trimmed = content.trim();
  const withoutFence = trimmed.replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "");
  const first = withoutFence.indexOf("{");
  const last = withoutFence.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("Das Modell hat keinen gültigen JSON-Plan geliefert.");
  return JSON.parse(withoutFence.slice(first, last + 1));
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const { id } = await context.params;
  const { data: mission, error: missionError } = await supabase
    .from("missions")
    .select("id,title,goal,status,input_context")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (missionError || !mission) return NextResponse.json({ error: "Mission nicht gefunden." }, { status: 404 });
  if (mission.status !== "draft") {
    return NextResponse.json({ error: "Nur Missionen im Entwurfsstatus können geplant werden." }, { status: 409 });
  }

  const { count, error: stepsReadError } = await supabase
    .from("mission_steps")
    .select("id", { count: "exact", head: true })
    .eq("mission_id", mission.id);
  if (stepsReadError) return NextResponse.json({ error: "Vorhandene Arbeitsschritte konnten nicht geprüft werden." }, { status: 500 });
  if ((count ?? 0) > 0) {
    return NextResponse.json({
      error: "Diese Mission enthält bereits Arbeitsschritte. Bestehende Schritte werden nicht automatisch überschrieben.",
      code: "mission_steps_already_exist",
    }, { status: 409 });
  }

  try {
    const currentDate = new Date().toISOString().slice(0, 10);
    const freeModel = await getVerifiedFreeChatModel();

    const completion = await createFreeOpenRouterCompletion({
      preferredModel: freeModel.id,
      maxTokens: 2200,
      reasoningEffort: "low",
