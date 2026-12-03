import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const workflowSchema = z.object({
  name: z.string().trim().min(1).max(140),
  description: z.string().trim().max(3000).default(""),
});

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const { data, error } = await supabase
    .from("workflows")
    .select("id,name,description,status,definition,created_at,updated_at")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false });

  if (error) return NextResponse.json({ error: "Workflows konnten nicht geladen werden." }, { status: 500 });
  return NextResponse.json({ workflows: data ?? [] });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  const parsed = workflowSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Bitte gib einen Namen für den Workflow ein." }, { status: 400 });

  const { data, error } = await supabase.from("workflows").insert({
    user_id: user.id,
    name: parsed.data.name,
    description: parsed.data.description,
    status: "draft",
    definition: { version: 1, steps: [] },
  }).select("id,name,description,status,definition,created_at,updated_at").single();

  if (error || !data) return NextResponse.json({ error: "Workflow konnte nicht gespeichert werden." }, { status: 500 });
  return NextResponse.json({ workflow: data }, { status: 201 });
}