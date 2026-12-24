import { NextResponse } from "next/server";
import { z } from "zod";
import { createDistributedRateLimiter, getClientIp, type RpcCapableClient } from "@/lib/rate-limit";
import { getAdminClient } from "@/lib/server/core";
import { supabaseAdmin } from "@/lib/supabase";

const CONTACT_EMAIL = "hello@ctrlon.app";

const checkContactRateLimit = createDistributedRateLimiter({
  maxRequests: 5,
  windowMs: 10 * 60 * 1000,
  namespace: "contact",
  getClient: () => getAdminClient() as RpcCapableClient | null,
});

const contactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(254)
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/),
  message: z.string().trim().min(10).max(4000),
  consent: z.literal(true),
  website: z.string().max(200).optional().nullable(),
});

function getClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("ENV FEHLT:", { url: !!url, key: !!key });
    return null;
  }
  return supabaseAdmin();
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rate = await checkContactRateLimit(ip);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Zu viele Anfragen. Bitte versuche es später erneut." },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }

  // Honeypot zuerst: Bots erhalten eine stille Erfolgsmeldung ohne DB-/Mail-Aktion.
  if (
    rawBody &&
    typeof rawBody === "object" &&
    "website" in rawBody &&
    typeof (rawBody as { website?: unknown }).website === "string" &&
    (rawBody as { website: string }).website.trim().length > 0
  ) {
    return NextResponse.json({
      ok: true,
      message: `Danke! Deine Nachricht ist eingegangen. Wir melden uns per E-Mail.`,
    });
  }

  const parsed = contactSchema.safeParse(rawBody);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    if (field === "name") {
      return NextResponse.json(
        { error: "Bitte gib deinen Namen an." },
        { status: 400 }
      );
    }
    if (field === "email") {
      return NextResponse.json(
        { error: "Bitte gib eine gültige E-Mail-Adresse ein." },
        { status: 400 }
      );
    }
    if (field === "message") {
      return NextResponse.json(
        { error: "Bitte gib eine Nachricht mit mindestens 10 Zeichen ein." },
        { status: 400 }
      );
    }
    if (field === "consent") {
      return NextResponse.json(
        { error: "Bitte stimme der Datenverarbeitung zu." },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: "Bitte prüfe deine Eingaben." },
      { status: 400 }
    );
  }

  const supabase = getClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: `Das Kontaktformular ist derzeit nicht verfügbar. Schreib uns direkt an ${CONTACT_EMAIL}.`,
      },
      { status: 503 }
    );
  }

  const { name, email, message } = parsed.data;
  const { error } = await supabase.from("contact_messages").insert({
    name,
    email,
    message,
  });

  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") {
      return NextResponse.json(
        {
          error: `Das Kontaktformular ist derzeit nicht verfügbar. Schreib uns direkt an ${CONTACT_EMAIL}.`,
        },
        { status: 503 }
      );
    }
    console.error("SUPABASE INSERT ERROR:", error.code ?? error.message);
    return NextResponse.json(
      { error: "Etwas ist schiefgelaufen." },
      { status: 500 }
    );
  }

  // Optionaler Hinweis per Resend, nur wenn konfiguriert. Die Nachricht ist
  // bereits gespeichert; ein Mailfehler ist daher kein Fehler fuer den Nutzer.
  if (process.env.RESEND_API_KEY) {
    try {
      const resendResponse = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.MAIL_FROM ?? "CTRLON <hello@ctrlon.app>",
          to: CONTACT_EMAIL,
          reply_to: email,
          subject: `Kontaktanfrage über ctrlon.app – ${name}`,
          text: `Name: ${name}\nE-Mail: ${email}\n\n${message}`,
        }),
      });
      if (!resendResponse.ok) {
        console.error("RESEND HTTP ERROR:", resendResponse.status);
      }
    } catch {
      console.error("RESEND NETWORK ERROR");
    }
  }

  return NextResponse.json({
    ok: true,
    message: `Danke! Deine Nachricht ist eingegangen. Wir melden uns per E-Mail.`,
  });
}
