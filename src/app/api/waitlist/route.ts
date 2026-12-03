
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

type WaitlistRequest = {
  email?: unknown;
  name?: unknown;
  usage_type?: unknown;
  usage?: unknown;
  usageType?: unknown;
  interest?: unknown;
  interests?: unknown;
  consent?: unknown;
};

function getClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    console.error("ENV FEHLT:", { url: !!url, key: !!key });
    return null;
  }

  return createClient(url, key, {
    auth: { persistSession: false },
  });
}

export async function GET() {
  const supabase = getClient();

  if (!supabase) {
    return NextResponse.json({ count: 0 });
  }

  const { count, error } = await supabase
    .from("waitlist")
    .select("*", { count: "exact", head: true });

  if (error) {
    console.error("SUPABASE COUNT ERROR:", error);
  }

  return NextResponse.json({ count: count ?? 0 });
}

export async function POST(request: Request) {
  const supabase = getClient();

  if (!supabase) {
    return NextResponse.json(
      { error: "Etwas ist schiefgelaufen." },
      { status: 500 }
    );
  }

  let body: WaitlistRequest;

  try {
    const parsed: unknown = await request.json();

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return NextResponse.json(
        { error: "Ungültige Anfrage." },
        { status: 400 }
      );
    }

    body = parsed as WaitlistRequest;
  } catch {
    return NextResponse.json(
      { error: "Ungültige Anfrage." },
      { status: 400 }
    );
  }

  const email =
    typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : "";

  const name =
    typeof body.name === "string" && body.name.trim()
      ? body.name.trim()
      : null;

  const usage =
    body.usage_type ?? body.usage ?? body.usageType ?? null;

  const interest = Array.isArray(body.interest)
    ? body.interest.filter(
        (item): item is string => typeof item === "string"
      )
    : Array.isArray(body.interests)
      ? body.interests.filter(
          (item): item is string => typeof item === "string"
        )
      : [];

  const consent = body.consent === true;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json(
      { error: "Bitte gib eine gültige E-Mail-Adresse ein." },
      { status: 400 }
    );
  }

  if (!consent) {
    return NextResponse.json(
      { error: "Bitte stimme der Datenverarbeitung zu." },
      { status: 400 }
    );
  }

  const { error } = await supabase.from("waitlist").insert({
    email,
    name,
    usage_type: usage || null,
    interest,
  });

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({
        ok: true,
        message: "Du stehst bereits auf der Warteliste.",
      });
    }

    console.error("SUPABASE INSERT ERROR:", error);

    return NextResponse.json(
      { error: "Etwas ist schiefgelaufen." },
      { status: 500 }
    );
  }

  if (process.env.RESEND_API_KEY) {
    try {
      await fetch("https://api.resend.com/emails", {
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
    } catch (error) {
      console.error("RESEND ERROR:", error);
    }
  }

  return NextResponse.json({
    ok: true,
    message: "Geschafft! Du stehst auf der Warteliste.",
  });
}
