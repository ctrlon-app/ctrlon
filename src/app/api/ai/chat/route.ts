import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { AIProviderError, createOpenRouterCompletion, listOpenRouterModels } from "@/lib/ai/openrouter";

export const runtime = "nodejs";

const requestSchema = z.object({
  model: z.string().trim().min(3).max(160),
  messages: z.array(z.object({
    role: z.enum(["system", "user", "assistant"]),
    content: z.string().min(1).max(20000),
  })).min(1).max(30),
  maxTokens: z.number().int().min(64).max(4096).optional(),
  allowPaid: z.boolean().default(false),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Die Modellanfrage ist unvollständig oder ungültig." }, { status: 400 });

  try {
    const models = await listOpenRouterModels();
    const selectedModel = models.find((item) => item.id === parsed.data.model);
    if (!selectedModel) return NextResponse.json({ error: "Das ausgewählte Modell ist nicht im aktuellen Provider-Katalog verfügbar." }, { status: 400 });

    const promptPrice = Number(selectedModel.pricing?.prompt);
    const completionPrice = Number(selectedModel.pricing?.completion);
    const isKnownFree = Number.isFinite(promptPrice) && Number.isFinite(completionPrice)
      && promptPrice === 0 && completionPrice === 0;
    if (!isKnownFree && !parsed.data.allowPaid) {
      return NextResponse.json({
        error: "Dieses Modell kann Kosten verursachen. Bestätige die kostenpflichtige Nutzung ausdrücklich, bevor CTRLON die Anfrage sendet.",
        code: "paid_model_confirmation_required",
      }, { status: 402 });
    }

    const result = await createOpenRouterCompletion({
      model: parsed.data.model,
      messages: parsed.data.messages,
      maxTokens: parsed.data.maxTokens,
    });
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
