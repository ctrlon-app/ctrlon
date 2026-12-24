import { streamText, type UIMessage, convertToModelMessages } from "ai";
import { z } from "zod";
import { createDistributedRateLimiter, type RpcCapableClient } from "@/lib/rate-limit";
import { getAdminClient } from "@/lib/server/core";
import { getProviderSecret } from "@/lib/server/provider-secrets";
import { createClient } from "@/lib/supabase/server";
import { loadUserAIContext } from "@/lib/server/context";
import { selectChatModel } from "@/lib/ai/chat-policy";
import { createOpenAICompatibleChatModel } from "@/lib/ai/openai-compatible-model";
import { validateResolvedProviderHost } from "@/lib/ai/egress";

export const maxDuration = 30;

const MAX_MESSAGES = 40;
const MAX_PART_CHARS = 8000;
const MAX_TOTAL_CHARS = 32000;
const MAX_OUTPUT_TOKENS = 1024;

const checkChatRateLimit = createDistributedRateLimiter({
  maxRequests: 20,
  windowMs: 5 * 60 * 1000,
  namespace: "chat",
  getClient: () => getAdminClient() as RpcCapableClient | null,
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

// Unbekannte Client-Felder (z. B. ein manipuliertes `model`) werden von Zod
// verworfen und nie für die Modellwahl verwendet.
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

  const rate = await checkChatRateLimit(user.id);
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

  // Modellwahl ausschließlich serverseitig nach den verbindlichen Kostenregeln
  // des AI Core (CTRLON_COST_MODE, CTRLON_ALLOW_PAID_FALLBACK, Policies).
  let model;
  try {
    const context = await loadUserAIContext(supabase, user.id);
    const selection = selectChatModel({
      env: process.env,
      providers: context.providers,
      catalog: context.catalog,
      requireEuOrZeroRetention: context.requireEuOrZeroRetention,
    });
    if (!selection.ok) {
      return Response.json(
        { error: selection.error, code: selection.code },
        { status: selection.status }
      );
    }
    if (selection.provider.isCustom) {
      const hostCheck = await validateResolvedProviderHost(selection.provider.baseUrl);
      if (!hostCheck.ok) {
        return Response.json({ error: "Provider-URL ist aus Sicherheitsgründen gesperrt.", code: "provider_url_blocked" }, { status: 422 });
      }
    }
    const admin = getAdminClient();
    const apiKey = selection.provider.isCustom
      ? admin
        ? await getProviderSecret(admin, user.id, selection.provider.key)
        : null
      : undefined;
    if (selection.provider.isCustom && !apiKey) {
      return Response.json(
        { error: "Provider-Schlüssel ist nicht verfügbar.", code: "provider_not_connected" },
        { status: 503 }
      );
    }
    model = createOpenAICompatibleChatModel({
      provider: selection.provider,
      model: selection.model,
      env: process.env,
      apiKey: apiKey ?? undefined,
    });
  } catch {
    console.error("CHAT MODEL SELECTION ERROR");
    return Response.json(
      { error: "KI-Dienst ist derzeit nicht verfügbar." },
      { status: 503 }
    );
  }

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
