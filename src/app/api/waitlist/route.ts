import { NextResponse } from "next/server";
import { z } from "zod";
import { createDistributedRateLimiter, getClientIp, type RpcCapableClient } from "@/lib/rate-limit";
import { getAdminClient } from "@/lib/server/core";
import { supabaseAdmin } from "@/lib/supabase";

const DEFAULT_FOUNDING_LIMIT = 100;
const ALLOWED_USAGE_TYPES = ["privat", "team", "unternehmen"] as const;
const ALLOWED_INTERESTS = [
  "KI-Modelle",
  "Agenten",
  "Wissen",
  "Workflows",
] as const;

const checkWaitlistRateLimit = createDistributedRateLimiter({
  maxRequests: 10,
  windowMs: 10 * 60 * 1000,
  namespace: "waitlist",
  getClient: () => getAdminClient() as RpcCapableClient | null,
});

const waitlistSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(254)
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/),
  name: z.string().trim().max(120).optional().nullable(),
  usage_type: z.enum(ALLOWED_USAGE_TYPES).optional().or(z.literal("")).nullable(),
  usage: z.enum(ALLOWED_USAGE_TYPES).optional().or(z.literal("")).nullable(),
  usageType: z.enum(ALLOWED_USAGE_TYPES).optional().or(z.literal("")).nullable(),
  interest: z.array(z.enum(ALLOWED_INTERESTS)).max(4).optional(),
  interests: z.array(z.enum(ALLOWED_INTERESTS)).max(4).optional(),
  consent: z.literal(true),
  website: z.string().max(200).optional().nullable(),
});

function getFoundingLimit(): number {
  const parsed = Number(process.env.NEXT_PUBLIC_FOUNDING_LIMIT);
  return Number.isInteger(parsed) && parsed > 0
    ? parsed
    : DEFAULT_FOUNDING_LIMIT;
}

function getClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("ENV FEHLT:", { url: !!url, key: !!key });
    return null;
  }
  return supabaseAdmin();
}

export async function GET() {
  const limit = getFoundingLimit();
  const supabase = getClient();
  if (!supabase) return NextResponse.json({ count: 0, limit });

  const { count, error } = await supabase
    .from("waitlist")
    .select("*", { count: "exact", head: true });

  if (error) console.error("SUPABASE COUNT ERROR:", error.code ?? error.message);
  return NextResponse.json({ count: count ?? 0, limit });
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rate = await checkWaitlistRateLimit(ip);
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

  // Honeypot zuerst prüfen: Bots erhalten eine stille Erfolgsmeldung ohne DB-/Mail-Aktion.
  if (
    rawBody &&
    typeof rawBody === "object" &&
    "website" in rawBody &&
    typeof (rawBody as { website?: unknown }).website === "string" &&
    (rawBody as { website: string }).website.trim().length > 0
  ) {
    return NextResponse.json({
      ok: true,
      message: "Geschafft! Du stehst auf der Warteliste.",
    });
  }

  const parsed = waitlistSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    if (firstIssue?.path[0] === "email") {
      return NextResponse.json(
        { error: "Bitte gib eine gültige E-Mail-Adresse ein." },
        { status: 400 }
      );
    }
    if (firstIssue?.path[0] === "consent") {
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
      { error: "Etwas ist schiefgelaufen." },
      { status: 500 }
    );
  }

  const { email, name, usage_type, usage, usageType, interest, interests } =
    parsed.data;
  const resolvedUsage = usage_type || usage || usageType || null;
  const resolvedInterest = Array.from(
    new Set(interest ?? interests ?? [])
  );

  const { error } = await supabase.from("waitlist").insert({
    email,
    name: name && name.length > 0 ? name : null,
    usage_type: resolvedUsage,
    interest: resolvedInterest,
  });

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({
        ok: true,
        already: true,
        message: "Du stehst bereits auf der Warteliste.",
      });
    }
    console.error("SUPABASE INSERT ERROR:", error.code ?? error.message);
    return NextResponse.json(
      { error: "Etwas ist schiefgelaufen." },
      { status: 500 }
    );
  }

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
          to: email,
          subject: "Willkommen auf der CTRLON-Warteliste",
          html: "<p>Danke für deine Anmeldung! Wir melden uns, sobald CTRLON startet.</p>",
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
    already: false,
    message: "Geschafft! Du stehst auf der Warteliste.",
  });
}
