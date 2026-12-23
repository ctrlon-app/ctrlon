import type { EnvLike } from "@/lib/ai/pricing";

export interface SendEmailInput {
  to: string;
  subject: string;
  body: string;
}

export type SendEmailResult =
  | { ok: true; messageId: string | null }
  | { ok: false; error: string };

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Versendet eine E-Mail über Resend, sofern konfiguriert.
 * Es werden keine Ersatz-/Testdaten versendet; fehlende Konfiguration führt
 * zu einem klaren Fehler.
 */
export async function sendEmail(
  input: SendEmailInput,
  options: { env?: EnvLike; fetchImpl?: typeof fetch } = {}
): Promise<SendEmailResult> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const apiKey = env.RESEND_API_KEY;

  if (!apiKey) {
    return {
      ok: false,
      error: "E-Mail-Versand ist nicht konfiguriert (RESEND_API_KEY fehlt).",
    };
  }

  const to = input.to.trim();
  if (!EMAIL_REGEX.test(to)) {
    return { ok: false, error: "Ungültige Empfängeradresse." };
  }

  const subject = input.subject.trim();
  if (subject.length === 0 || subject.length > 300) {
    return { ok: false, error: "Betreff fehlt oder ist zu lang." };
  }

  const body = input.body.trim();
  if (body.length === 0 || body.length > 50000) {
    return { ok: false, error: "E-Mail-Text fehlt oder ist zu lang." };
  }

  const from = env.MAIL_FROM ?? "CTRLON <hello@ctrlon.app>";

  let response: Response;
  try {
    response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, text: body }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      return { ok: false, error: "E-Mail-Versand hat das Zeitlimit überschritten." };
    }
    return { ok: false, error: "E-Mail-Dienst ist nicht erreichbar." };
  }

  if (!response.ok) {
    return {
      ok: false,
      error: `E-Mail-Versand fehlgeschlagen (Status ${response.status}).`,
    };
  }

  let messageId: string | null = null;
  try {
    const payload = (await response.json()) as { id?: unknown };
    if (typeof payload.id === "string") messageId = payload.id;
  } catch {
    // Antwort ohne JSON ist für den Versand unkritisch.
  }

  return { ok: true, messageId };
}
