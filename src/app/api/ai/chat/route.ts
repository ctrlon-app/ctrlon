import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { AIProviderError, createOpenRouterCompletion } from "@/lib/ai/openrouter";

export const runtime = "nodejs";

const requestSchema = z.object({
  model: z.string().trim().min(3).max(160),
  messages: z.array(z.object({
    role: z.enum(["system", "user", "assistant"]),
    content: z.string().min(1).max(20000),
  })).min(1).max(30),
  maxTokens: z.number().int().min(64).max(4096).optional(),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Die Modellanfrage ist unvollständig oder ungültig." }, { status: 400 });

  try {
    const result = await createOpenRouterCompletion(parsed.data);
    return NextResponse.json({
      provider: "openrouter",
      model: parsed.data.model,
      content: result.content,
      usage: result.usage,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (caught) {
    if (caught instanceof AIProviderError) {
      return NextResponse.json({ error: caught.message, code: caught.code }, { status: caught.status });
    }
    return NextResponse.json({ error: "Die KI-Anfrage konnte nicht verarbeitet werden." }, { status: 502 });
  }
}
