import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const agentSchema = z.object({
  name: z.string().trim().min(1).max(100),
  role: z.enum(["planner", "researcher", "executor", "reviewer", "coordinator", "custom"]),
  description: z.string().trim().max(2000).default(""),
  systemPrompt: z.string().trim().max(12000).default(""),
  capabilities: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  modelPreference: z.string().trim().max(120).nullable().default(null),
});

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const { data, error } = await supabase
    .from("agents")
    .select("id,name,slug,role,description,capabilities,model_preference,status,is_system,created_at,updated_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  if (error) return NextResponse.json({ error: "Agenten konnten nicht geladen werden." }, { status: 500 });
  return NextResponse.json({ agents: data ?? [] });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  const parsed = agentSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Bitte prüfe Name und Rolle des Agenten." }, { status: 400 });

  const slug = parsed.data.name.toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    .slice(0, 80) || "agent";

  const { data, error } = await supabase.from("agents").insert({
    user_id: user.id,
    name: parsed.data.name,
    slug: `${slug}-${crypto.randomUUID().slice(0, 8)}`,
    role: parsed.data.role,
    description: parsed.data.description,
    system_prompt: parsed.data.systemPrompt,
    capabilities: parsed.data.capabilities,
    model_preference: parsed.data.modelPreference,
  }).select("id,name,slug,role,description,capabilities,model_preference,status,is_system,created_at").single();

  if (error || !data) return NextResponse.json({ error: "Agent konnte nicht gespeichert werden." }, { status: 500 });
  return NextResponse.json({ agent: data }, { status: 201 });
}