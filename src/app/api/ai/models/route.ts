import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { listOpenRouterModels } from "@/lib/ai/openrouter";

export const runtime = "nodejs";

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  try {
    const models = await listOpenRouterModels();
    return NextResponse.json({
      provider: "openrouter",
      configured: Boolean(process.env.OPENROUTER_API_KEY),
      models,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "Modellliste konnte nicht geladen werden.";
    return NextResponse.json({
      provider: "openrouter",
      configured: Boolean(process.env.OPENROUTER_API_KEY),
      models: [],
      error: message,
    }, { status: 502 });
  }
}
