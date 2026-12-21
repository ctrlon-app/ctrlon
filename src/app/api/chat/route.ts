import { streamText, type UIMessage, convertToModelMessages } from "ai";
import { z } from "zod";
import { createRateLimiter } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 30;

const MAX_MESSAGES = 40;
const MAX_PART_CHARS = 8000;
const MAX_TOTAL_CHARS = 32000;
const MAX_OUTPUT_TOKENS = 1024;

const checkChatRateLimit = createRateLimiter({
  maxRequests: 20,
  windowMs: 5 * 60 * 1000,
});

const textPartSchema = z.object({
  type: z.literal("text"),
  text: z.string().max(MAX_PART_CHARS),
  state: z.enum(["streaming", "done"]).optional(),
});

const stepStartPartSchema = z.object({
  type: z.literal("step-start"),
});

const reasoningPartSchema = z.object({
  type: z.literal("reasoning"),
  text: z.string().max(MAX_PART_CHARS),
  state: z.enum(["streaming", "done"]).optional(),
});

const partSchema = z.discriminatedUnion("type", [
  textPartSchema,
  stepStartPartSchema,
  reasoningPartSchema,
]);

const messageSchema = z.object({
  id: z.string().max(200).optional(),
  role: z.enum(["user", "assistant"]),
  parts: z.array(partSchema).min(1).max(30),
});

const chatRequestSchema = z.object({
  messages: z.array(messageSchema).min(1).max(MAX_MESSAGES),
});

export async function POST(req: Request) {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    return Response.json(
      { error: "Authentifizierung derzeit nicht verfügbar." },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return Response.json({ error: "Nicht angemeldet." }, { status: 401 });
  }

  const rate = checkChatRateLimit(user.id);
  if (!rate.allowed) {
    return Response.json(
      {
        error:
          "Du hast zu viele Anfragen in kurzer Zeit gesendet. Bitte warte kurz.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  if (!process.env.AI_GATEWAY_API_KEY) {
    return Response.json(
      { error: "KI-Dienst ist derzeit nicht konfiguriert." },
      { status: 503 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }

  const parsed = chatRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      { error: "Nachrichtenformat oder -länge ungültig." },
      { status: 400 }
    );
  }

  const totalChars = parsed.data.messages.reduce(
    (sum, message) =>
      sum +
      message.parts.reduce(
        (pSum, part) => pSum + ("text" in part ? part.text.length : 0),
        0
      ),
    0
  );
  if (totalChars > MAX_TOTAL_CHARS) {
    return Response.json(
      { error: "Die Konversation ist zu lang. Bitte starte eine neue Aufgabe." },
      { status: 400 }
    );
  }

  // Hinweis: Aktuell noch über Vercel AI Gateway (vor OpenRouter-/free_only-Migration).
  // Modell per Env überschreibbar; Kosten pro Aufruf durch maxOutputTokens + Rate-Limit begrenzt.
  const model = process.env.CTRLON_CHAT_MODEL ?? "openai/gpt-4o-mini";

  try {
    const modelMessages = await convertToModelMessages(
      parsed.data.messages as unknown as UIMessage[]
    );

    const result = streamText({
      model,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      system: `Du bist CTRLON, ein professioneller KI-Assistent für Unternehmer und Selbstständige.

Deine Aufgabe ist es, komplexe Aufgaben in klare, ausführbare Schritte zu zerlegen.

Antworte präzise, strukturiert und auf Deutsch.

Wenn dir Informationen fehlen, stelle gezielte Rückfragen, bevor du handelst.`,
      messages: modelMessages,
    });

    return result.toUIMessageStreamResponse();
  } catch {
    console.error("CHAT ROUTE ERROR");
    return Response.json(
      { error: "Die Antwort konnte nicht erstellt werden. Bitte versuche es erneut." },
      { status: 500 }
    );
  }
}
