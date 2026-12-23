// Lokaler End-to-End-Test gegen die lokale Supabase-Instanz und den lokalen Dev-Server.
// Kein produktiver Zugriff, keine echten E-Mails (Mailpit), keine bezahlten Provider.
//
// Aufruf (Beispiel):
//   eval "$(supabase status -o env | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=')"
//   NEXT_PUBLIC_SUPABASE_URL="$API_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY" \
//   SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" node tests/e2e-local.mjs
//
// Hinweis: Der Dev-Server muss mit denselben lokalen Supabase-Werten laufen.

import assert from "node:assert/strict";
import { createServerClient } from "@supabase/ssr";

const APP = process.env.E2E_APP_URL ?? "http://127.0.0.1:3000";
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";

if (!SB || !ANON) {
  console.error("Lokale Supabase-Env fehlt (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).");
  process.exit(2);
}

const results = [];
function record(name, detail = "") {
  results.push({ name, detail });
  console.log(`PASS  ${name}${detail ? ` – ${detail}` : ""}`);
}
function check(condition, message) {
  assert.ok(condition, message);
}

function granularFeedback() {
  return "E2E Feedback über neue Feedback-API.";
}

async function http(path, options = {}) {
  const {
    method = "GET",
    body,
    cookie,
    headers = {},
    redirect = "manual",
    base = APP,
  } = options;
  const response = await fetch(`${base}${path}`, {
    method,
    redirect,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      Accept: "application/json",
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    // HTML oder leer
  }
  return { status: response.status, headers: response.headers, text, json };
}

function mergeSetCookies(current, headers) {
  const next = new Map(current);
  for (const raw of headers) {
    const [pair, ...attrs] = raw.split(";");
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    const expired = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === "";
    if (expired) next.delete(name);
    else next.set(name, value);
  }
  return next;
}

function cookieHeader(jar) {
  return Array.from(jar.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

function decodeHtml(value) {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&#x2F;", "/")
    .replaceAll("&#47;", "/")
    .replaceAll("&quot;", '"');
}

async function waitForMagicLink(email, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const listRes = await fetch(`${MAILPIT}/api/v1/messages?limit=50`);
    if (listRes.ok) {
      const list = await listRes.json();
      const messages = Array.isArray(list.messages) ? list.messages : [];
      for (const message of messages) {
        const recipients = JSON.stringify(message.To ?? message.to ?? "");
        if (!recipients.includes(email)) continue;
        const detailRes = await fetch(`${MAILPIT}/api/v1/message/${message.ID ?? message.id}`);
        if (!detailRes.ok) continue;
        const detail = await detailRes.json();
        const raw = `${detail.HTML ?? ""}\n${detail.Text ?? ""}`;
        const matches = raw.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
        const link = matches
          .map(decodeHtml)
          .map((url) => url.replace(/[),.;]+$/, ""))
          .find((url) => url.includes("/auth/v1/verify"));
        if (link) return link;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error("Kein Magic-Link in Mailpit gefunden.");
}

async function signInViaMagicLink(email) {
  const jar = new Map();
  const ssr = createServerClient(SB, ANON, {
    cookies: {
      getAll: () => Array.from(jar.entries()).map(([name, value]) => ({ name, value })),
      setAll: (cookies) => {
        for (const { name, value } of cookies) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
  });

  const { error: otpError } = await ssr.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${APP}/auth/callback`, shouldCreateUser: true },
  });
  check(!otpError, `OTP-Versand fehlgeschlagen: ${otpError?.message ?? "unbekannt"}`);
  record("Registrierung/Login: Magic-Link per lokalem Mailpit versendet");

  const link = await waitForMagicLink(email);
  const verify = await fetch(link, { redirect: "manual" });
  const location = verify.headers.get("location");
  const callbackJar = mergeSetCookies(jar, verify.headers.getSetCookie?.() ?? []);
  check(location, "GoTrue-Verify lieferte keinen Redirect.");
  const callbackUrl = new URL(location, SB);
  const code = callbackUrl.searchParams.get("code");
  check(code, `Kein Auth-Code im Redirect (Pfad ${callbackUrl.pathname}).`);

  const callbackPath = `/auth/callback?code=${encodeURIComponent(code)}`;
  const callbackResponse = await fetch(`${APP}${callbackPath}`, {
    redirect: "manual",
    headers: { Cookie: cookieHeader(callbackJar) },
  });
  check(
    callbackResponse.status >= 300 && callbackResponse.status < 400,
    `Callback-Status unerwartet: ${callbackResponse.status}`
  );
  const callbackLocation = callbackResponse.headers.get("location") ?? "";
  check(
    !callbackLocation.includes("error="),
    `Callback leitete auf Fehler um: ${callbackLocation}`
  );
  const sessionJar = mergeSetCookies(
    callbackJar,
    callbackResponse.headers.getSetCookie?.() ?? []
  );
  check(sessionJar.size > 0, "Keine Session-Cookies nach Callback erhalten.");
  record("Registrierung/Login: /auth/callback setzt Session-Cookies");
  return cookieHeader(sessionJar);
}

async function main() {
  // --- Öffentliche Website / Formulare ---
  const publicPages = [
    "/",
    "/konzept",
    "/funktionen",
    "/beispiel",
    "/kontakt",
    "/login",
    "/impressum",
    "/datenschutz",
  ];
  for (const path of publicPages) {
    const res = await http(path, { headers: { Accept: "text/html" } });
    check(res.status === 200, `Öffentliche Seite ${path} antwortet ${res.status}`);
  }
  record("Website: öffentliche Seiten erreichbar", publicPages.join(", "));

  const homeHtml = (await http("/", { headers: { Accept: "text/html" } })).text;
  for (const needle of [
    "<title>CTRLON – Control Your AI.</title>",
    'property="og:title"',
    'name="description"',
    'rel="canonical"',
    'href="/konzept"',
    'href="/funktionen"',
    'href="/beispiel"',
    'href="/kontakt"',
    'href="/login"',
  ]) {
    check(homeHtml.includes(needle), `Startseite enthält ${needle} nicht`);
  }
  record("Website: Startseite Navigation + SEO-Metadaten");

  const konzeptHtml = (await http("/konzept", { headers: { Accept: "text/html" } })).text;
  check(konzeptHtml.includes("Kommandozentrale"), "Konzeptseite ohne Kernaussage");
  check(konzeptHtml.includes("<title>Konzept – CTRLON</title>"), "Konzept-Titel fehlt");
  const funktionenHtml = (await http("/funktionen", { headers: { Accept: "text/html" } })).text;
  check(funktionenHtml.includes("Kernfunktionen"), "Funktionenseite ohne Kernfunktionen");
  const beispielHtml = (await http("/beispiel", { headers: { Accept: "text/html" } })).text;
  check(beispielHtml.includes("Beispielziel"), "Beispielseite ohne Beispielziel");
  const kontaktHtml = (await http("/kontakt", { headers: { Accept: "text/html" } })).text;
  check(kontaktHtml.includes("hello@ctrlon.app"), "Kontaktseite ohne Kontaktadresse");
  const loginHtml = (await http("/login", { headers: { Accept: "text/html" } })).text;
  check(loginHtml.includes("<title>Anmelden – CTRLON</title>"), "Login-Titel fehlt");
  record("Website: Seiteninhalte und Titel je Seite");

  const robotsTxt = await http("/robots.txt");
  check(robotsTxt.status === 200 && robotsTxt.text.includes("Sitemap:"), "robots.txt fehlerhaft");
  const sitemapXml = await http("/sitemap.xml");
  check(sitemapXml.status === 200 && sitemapXml.text.includes("/konzept"), "sitemap.xml unvollständig");
  const notFound = await http("/gibt-es-diesen-pfad-nicht", { headers: { Accept: "text/html" } });
  check(notFound.status === 404 && notFound.text.includes("existiert nicht"), `404-Seite unerwartet (${notFound.status})`);
  record("Website: robots.txt, sitemap.xml, 404-Seite");

  const homeHeaders = await http("/", { headers: { Accept: "text/html" } });
  check(homeHeaders.headers.get("x-content-type-options") === "nosniff", "X-Content-Type-Options fehlt");
  check(homeHeaders.headers.get("x-frame-options") === "DENY", "X-Frame-Options fehlt");
  check(homeHeaders.headers.get("referrer-policy") === "strict-origin-when-cross-origin", "Referrer-Policy fehlt");
  check(
    (homeHeaders.headers.get("permissions-policy") ?? "").includes("camera=()"),
    "Permissions-Policy fehlt"
  );
  check(!homeHeaders.headers.get("x-powered-by"), "X-Powered-By sollte deaktiviert sein");
  record("Website: Sicherheits-Header gesetzt");

  // Eigene Test-IP pro Lauf, damit DB-persistente Rate-Limit-Buckets
  // wiederholte lokale E2E-Läufe nicht blockieren.
  const e2eIp = `203.0.113.${Math.floor(Math.random() * 250) + 1}`;
  const formHeaders = { "X-Forwarded-For": e2eIp };
  const before = await http("/api/waitlist");
  check(before.status === 200 && typeof before.json?.count === "number", "Waitlist GET fehlgeschlagen");
  const waitlistEmail = `e2e-waitlist-${Date.now()}@example.com`;
  const waitlistPost = await http("/api/waitlist", {
    method: "POST",
    headers: formHeaders,
    body: {
      email: waitlistEmail,
      name: "E2E Test",
      usage_type: "team",
      interest: ["KI-Modelle", "Wissen"],
      consent: true,
    },
  });
  check(waitlistPost.status === 200 && waitlistPost.json?.ok === true, "Waitlist POST fehlgeschlagen");
  const after = await http("/api/waitlist");
  check(after.json.count === before.json.count + 1, "Waitlist-Count nicht um 1 erhöht");
  const duplicate = await http("/api/waitlist", {
    method: "POST",
    headers: formHeaders,
    body: { email: waitlistEmail, consent: true },
  });
  check(duplicate.status === 200 && duplicate.json?.already === true, "Duplikat nicht erkannt");
  const invalidWaitlist = await http("/api/waitlist", {
    method: "POST",
    headers: formHeaders,
    body: { email: "keine-mail", consent: true },
  });
  check(invalidWaitlist.status === 400, "Ungültige Waitlist-Eingabe nicht abgelehnt");
  record("Website: Waitlist-Formular", "POST, Count, Duplikat, Validierungsfehler");

  // RLS-Schutz: direkter PostgREST-Zugriff auf waitlist mit anon-Key verboten.
  const direct = await fetch(`${SB}/rest/v1/waitlist?select=*`, {
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}` },
  });
  check([401, 403].includes(direct.status), `waitlist nicht gegen anon geschützt (${direct.status})`);
  record("DB/RLS: direkter waitlist-Zugriff mit anon-Key blockiert", `Status ${direct.status}`);

  // --- Kontaktformular ---
  const contactServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  check(contactServiceKey, "SUPABASE_SERVICE_ROLE_KEY für DB-Prüfung fehlt");
  const contactEmail = `e2e-kontakt-${Date.now()}@example.com`;
  const contactPost = await http("/api/contact", {
    method: "POST",
    headers: formHeaders,
    body: {
      name: "E2E Kontakt",
      email: contactEmail,
      message: "Dies ist eine lokale Testnachricht über das Kontaktformular.",
      consent: true,
    },
  });
  check(contactPost.status === 200 && contactPost.json?.ok === true, `Kontakt POST liefert ${contactPost.status}`);
  const contactRowsRes = await fetch(
    `${SB}/rest/v1/contact_messages?select=id,email,message&email=eq.${encodeURIComponent(contactEmail)}`,
    {
      headers: {
        apikey: contactServiceKey,
        Authorization: `Bearer ${contactServiceKey}`,
      },
    }
  );
  const contactRows = await contactRowsRes.json();
  check(Array.isArray(contactRows) && contactRows.length === 1, "Kontaktnachricht nicht gespeichert");
  const invalidContact = await http("/api/contact", {
    method: "POST",
    headers: formHeaders,
    body: { name: "E2E", email: "keine-mail", message: "zu kurz", consent: true },
  });
  check(invalidContact.status === 400, `Ungültiger Kontakt liefert ${invalidContact.status}`);
  const noConsentContact = await http("/api/contact", {
    method: "POST",
    headers: formHeaders,
    body: { name: "E2E", email: contactEmail, message: "Nachricht ohne Zustimmung zum Speichern." },
  });
  check(noConsentContact.status === 400, `Kontakt ohne Zustimmung liefert ${noConsentContact.status}`);
  const honeypotEmail = `e2e-honeypot-${Date.now()}@example.com`;
  const honeypot = await http("/api/contact", {
    method: "POST",
    headers: formHeaders,
    body: {
      name: "Bot",
      email: honeypotEmail,
      message: "Honeypot-Nachricht sollte nicht gespeichert werden.",
      consent: true,
      website: "https://spam.example",
    },
  });
  check(honeypot.status === 200 && honeypot.json?.ok === true, "Honeypot-Antwort unerwartet");
  const honeypotRows = await (
    await fetch(
      `${SB}/rest/v1/contact_messages?select=id&email=eq.${encodeURIComponent(honeypotEmail)}`,
      {
        headers: {
          apikey: contactServiceKey,
          Authorization: `Bearer ${contactServiceKey}`,
        },
      }
    )
  ).json();
  check(Array.isArray(honeypotRows) && honeypotRows.length === 0, "Honeypot wurde gespeichert");
  const directContact = await fetch(`${SB}/rest/v1/contact_messages?select=*`, {
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}` },
  });
  check([401, 403].includes(directContact.status), `contact_messages nicht gegen anon geschützt (${directContact.status})`);
  record("Website: Kontaktformular", "POST, Persistenz, Validierung, Honeypot, RLS");

  // --- Zugriffsschutz App/API ---
  const appUnauth = await http("/app", { headers: { Accept: "text/html" } });
  check(appUnauth.status >= 300 && appUnauth.status < 400, "Unauthentifizierter /app-Aufruf wird nicht umgeleitet");
  check((appUnauth.headers.get("location") ?? "").includes("/login"), "Weiterleitung führt nicht zu /login");
  const apiUnauth = await http("/api/missions");
  check(apiUnauth.status === 401, `Unauthentifizierte API liefert ${apiUnauth.status}`);
  record("Zugriffsschutz: /app → /login, API 401");

  // --- Registrierung/Login per Magic-Link ---
  const userEmail = `e2e-${Date.now()}@example.com`;
  const cookie = await signInViaMagicLink(userEmail);

  const appAuthed = await http("/app", { cookie, headers: { Accept: "text/html" } });
  check(appAuthed.status === 200, `Angemeldeter /app-Aufruf liefert ${appAuthed.status}`);
  record("App: /app nach Login erreichbar");

  // --- Profil, Richtlinien, Wissen, Agenten, Provider, Dashboard ---
  const profileGet = await http("/api/profile", { cookie });
  check(profileGet.status === 200 && profileGet.json?.profile, "Profil konnte nicht geladen werden");
  const profilePatch = await http("/api/profile", {
    method: "PATCH",
    cookie,
    body: { display_name: "E2E Nutzer", company: "Test", locale: "de", timezone: "Europe/Berlin" },
  });
  check(profilePatch.status === 200, `Profil-PATCH liefert ${profilePatch.status}`);
  record("Plattform: Profil lesen/speichern");

  const providers = await http("/api/providers", { cookie });
  check(providers.status === 200 && providers.json?.cost_mode === "free_only", "Provider-Kontext/Kostenmodus fehlt");
  check(providers.json?.allow_paid_fallback === false, "Paid-Fallback nicht deaktiviert");
  record("Plattform: Provider-Übersicht", `kostenmodus=${providers.json.cost_mode}`);

  const policyCreate = await http("/api/policies", {
    method: "POST",
    cookie,
    body: {
      rule_type: "cost",
      name: "E2E Kostenlimit",
      config_json: { maxCostEurPerStep: 0 },
    },
  });
  check(policyCreate.status === 201 || policyCreate.status === 200, `Policy POST liefert ${policyCreate.status}`);
  const policies = await http("/api/policies", { cookie });
  check(policies.status === 200 && Array.isArray(policies.json?.policies), "Policies konnten nicht geladen werden");
  const createdPolicy = policies.json.policies.find((p) => p.name === "E2E Kostenlimit");
  check(createdPolicy, "Erstellte Policy fehlt in Liste");
  const policyDelete = await http(`/api/policies/${createdPolicy.id}`, { method: "DELETE", cookie });
  check([200, 204].includes(policyDelete.status), `Policy DELETE liefert ${policyDelete.status}`);
  record("Plattform: Richtlinie erstellen/listen/löschen");

  const knowledgeCreate = await http("/api/knowledge", {
    method: "POST",
    cookie,
    body: { kind: "note", title: "E2E Wissen", content: "Testwissen für den lokalen Ablauf.", tags: ["e2e"] },
  });
  check(knowledgeCreate.status === 201 || knowledgeCreate.status === 200, `Knowledge POST liefert ${knowledgeCreate.status}`);
  const knowledgeList = await http("/api/knowledge", { cookie });
  check(knowledgeList.status === 200, "Knowledge GET fehlgeschlagen");
  const knowledgeId = knowledgeCreate.json?.item?.id ?? knowledgeCreate.json?.knowledge?.id ?? knowledgeCreate.json?.id;
  check(knowledgeId, "Knowledge-ID fehlt in Antwort");
  const knowledgeDelete = await http(`/api/knowledge/${knowledgeId}`, { method: "DELETE", cookie });
  check([200, 204].includes(knowledgeDelete.status), `Knowledge DELETE liefert ${knowledgeDelete.status}`);
  record("Plattform: Wissen erstellen/listen/löschen");

  const agentKey = `e2e-agent-${Date.now()}`;
  const agentCreate = await http("/api/agents", {
    method: "POST",
    cookie,
    body: {
      key: agentKey,
      name: "E2E Agent",
      role: "custom",
      description: "Testagent",
      system_prompt: "Du bist ein Testagent und antwortest kurz auf Deutsch.",
      capabilities: ["analyze"],
      preferred_model_slug: null,
    },
  });
  check(agentCreate.status === 201 || agentCreate.status === 200, `Agent POST liefert ${agentCreate.status}`);
  const agents = await http("/api/agents", { cookie });
  check(agents.status === 200, "Agent GET fehlgeschlagen");
  const agentId =
    agentCreate.json?.agent?.id ??
    (Array.isArray(agents.json?.agents)
      ? agents.json.agents.find((a) => a.key === agentKey)?.id
      : null);
  check(agentId, "Agent-ID nicht gefunden");
  const agentPatch = await http(`/api/agents/${agentId}`, {
    method: "PATCH",
    cookie,
    body: { name: "E2E Agent aktualisiert" },
  });
  check(agentPatch.status === 200 && agentPatch.json?.agent?.name === "E2E Agent aktualisiert", `Agent PATCH liefert ${agentPatch.status}`);
  const agentDelete = await http(`/api/agents/${agentId}`, { method: "DELETE", cookie });
  check([200, 204].includes(agentDelete.status), `Agent DELETE liefert ${agentDelete.status}`);
  record("Plattform: Agent erstellen/aktualisieren/löschen");

  const dashboard = await http("/api/dashboard", { cookie });
  check(dashboard.status === 200, `Dashboard liefert ${dashboard.status}`);
  record("Plattform: Dashboard-Daten");

  // --- Kostenmodus-Obergrenze ---
  const paidMission = await http("/api/missions", {
    method: "POST",
    cookie,
    body: { goal: "Unzulässiger kostenpflichtiger Test", task_type: "general", cost_mode: "user_approved_paid" },
  });
  check(paidMission.status === 422, `Paid-Kostenmodus liefert ${paidMission.status} statt 422`);
  record("Kostenregel: user_approved_paid wird bei free_only abgelehnt", "422");

  // --- Mission 1: bestätigter Plan mit Freigabe-Gate (kontrollierte Ausführung) ---
  const missionCreate = await http("/api/missions", {
    method: "POST",
    cookie,
    body: {
      goal: "E2E Ablauf: geregelte Änderung mit Freigabe dokumentieren",
      task_type: "automation",
      cost_mode: "free_only",
    },
  });
  check(missionCreate.status === 201 && missionCreate.json?.mission?.id, "Mission konnte nicht erstellt werden");
  const missionId = missionCreate.json.mission.id;
  check(missionCreate.json.mission.status === "draft", "Neue Mission nicht im Status draft");
  record("Mission: erstellen", `id=${missionId}`);

  const planSave = await http(`/api/missions/${missionId}/plan`, {
    method: "POST",
    cookie,
    body: {
      steps: [
        {
          step_order: 1,
          title: "E2E Änderung am Missionskontext",
          action_type: "modify_data",
          estimated_cost_eur: 0,
          input_json: {
            instructions: "Setze die E2E-Markierung im Missionskontext.",
            context_patch: { e2e_marker: "ok" },
          },
        },
      ],
    },
  });
  check(planSave.status === 201, `Plan speichern liefert ${planSave.status}`);
  check(planSave.json?.mission?.status === "awaiting_confirmation", "Mission nicht awaiting_confirmation");
  record("Mission: Plan speichern", "awaiting_confirmation");

  const confirm = await http(`/api/missions/${missionId}/confirm`, { method: "POST", cookie });
  check(confirm.status === 200 && confirm.json?.mission?.status === "running", `Bestätigung liefert ${confirm.status}`);
  record("Mission: Plan bestätigen", "running");

  const exec1 = await http(`/api/missions/${missionId}/execute`, { method: "POST", cookie });
  check(exec1.status === 200 && exec1.json?.ok === true, `Ausführung 1 liefert ${exec1.status}`);
  check(exec1.json?.missionStatus === "awaiting_approval", `Erwartet awaiting_approval, war ${exec1.json?.missionStatus}`);
  check(Array.isArray(exec1.json?.awaitingApprovalStepIds) && exec1.json.awaitingApprovalStepIds.length === 1, "Keine Freigabe angefordert");
  record("Mission: Ausführung stoppt am Freigabe-Gate", "awaiting_approval");

  const detail1 = await http(`/api/missions/${missionId}`, { cookie });
  check(detail1.status === 200, "Mission-Detail fehlgeschlagen");
  const pendingApproval = (detail1.json?.approvals ?? []).find((a) => a.status === "pending");
  check(pendingApproval, "Keine offene Freigabe gefunden");
  check(detail1.json.mission.status === "awaiting_approval", "Mission nicht awaiting_approval");
  record("Approval: offene Freigabe sichtbar");

  const decision = await http(`/api/approvals/${pendingApproval.id}/decision`, {
    method: "POST",
    cookie,
    body: { decision: "approved" },
  });
  check(decision.status === 200, `Freigabe-Entscheidung liefert ${decision.status}`);
  check(decision.json?.stepStatus === "pending", "Schritt nicht wieder auf pending gesetzt");
  check(decision.json?.missionStatus === "running", `Mission nicht fortgesetzt (${decision.json?.missionStatus})`);
  record("Approval: Freigabe erteilt", "Schritt pending, Mission running");

  const exec2 = await http(`/api/missions/${missionId}/execute`, { method: "POST", cookie });
  check(exec2.status === 200 && exec2.json?.ok === true, `Ausführung 2 liefert ${exec2.status}`);
  check(exec2.json?.missionStatus === "completed", `Mission nicht completed (${exec2.json?.missionStatus})`);
  check(exec2.json?.evaluation, "Keine Evaluation nach Abschluss");
  check(exec2.json.evaluation.memoryId, "Keine Mission Memory nach Abschluss");
  record("Mission: Ausführung nach Freigabe", "completed inkl. Evaluation + Memory");

  const detail2 = await http(`/api/missions/${missionId}`, { cookie });
  check(detail2.status === 200, "Mission-Detail 2 fehlgeschlagen");
  const detail = detail2.json;
  check(detail.mission.status === "completed", "Missionstatus im Detail nicht completed");
  check(detail.mission.context_json?.e2e_marker === "ok", "Missionskontext wurde nicht aktualisiert");
  check(detail.steps.every((s) => s.status === "completed"), "Nicht alle Schritte completed");
  check(detail.evaluations.length >= 1, "Keine gespeicherte Evaluation");
  check(detail.runLogs.length > 0, "Keine Run-Logs gespeichert");
  const eventTypes = new Set(detail.auditEvents.map((e) => e.event_type));
  for (const expected of [
    "mission.created",
    "mission.plan_saved",
    "mission.confirmed",
    "mission.execution_started",
    "approval.requested",
    "approval.approved",
    "step.completed",
    "mission.completed",
    "mission.evaluated",
  ]) {
    check(eventTypes.has(expected), `Audit-Event fehlt: ${expected}`);
  }
  record("Nachvollziehbarkeit: Audit-Events, Run-Logs, Evaluation, Kontext");

  const memory = await http("/api/memory", { cookie });
  check(memory.status === 200, "Memory GET fehlgeschlagen");
  const memoryRows = memory.json?.memories ?? [];
  check(memoryRows.some((m) => m.task_type === "automation"), "Keine Mission Memory für automation");
  record("Mission Memory: Eintrag vorhanden");

  const evaluate = await http(`/api/missions/${missionId}/evaluate`, {
    method: "POST",
    cookie,
    body: { user_rating: 5, correction_notes: "E2E-Nutzerkorrektur gespeichert." },
  });
  check(evaluate.status === 200, `Manuelle Evaluation liefert ${evaluate.status}`);
  check(evaluate.json?.outcome?.quality_score >= 0, "Outcome ohne quality_score");
  check(evaluate.json?.memory, "Memory bei Nutzerbewertung nicht aktualisiert");
  record("Mission: Nutzerbewertung/Korrektur", `memory=${evaluate.json.memory.action}`);

  // --- Mission 2: Plan-Generierung ohne verbundenes Free-Modell (ehrlicher Fehler) ---
  const mission2 = await http("/api/missions", {
    method: "POST",
    cookie,
    body: {
      goal: "Recherchiere Markt und Quellen für den E2E-Test",
      task_type: "research",
      cost_mode: "free_only",
    },
  });
  check(mission2.status === 201, "Mission 2 konnte nicht erstellt werden");
  const mission2Id = mission2.json.mission.id;

  const optimizer = await http("/api/optimizer/recommend", {
    method: "POST",
    cookie,
    body: { goal: "Recherchiere Markt und Quellen", task_type: "research", cost_mode: "free_only" },
  });
  check(optimizer.status === 200, `Optimizer recommend liefert ${optimizer.status}`);
  check(Array.isArray(optimizer.json?.recommendation?.steps) && optimizer.json.recommendation.steps.length > 0, "Optimizer liefert keine Schritte");
  record("Optimizer: Empfehlung erzeugt", `${optimizer.json.recommendation.steps.length} Schritte`);

  const planGenerate = await http(`/api/missions/${mission2Id}/plan/generate`, {
    method: "POST",
    cookie,
    body: {},
  });
  check(planGenerate.status === 201, `Plan generate liefert ${planGenerate.status}`);
  check(planGenerate.json?.mission?.status === "awaiting_confirmation", "Mission nach Plan-Generierung nicht awaiting_confirmation");
  check(Array.isArray(planGenerate.json?.steps) && planGenerate.json.steps.length >= 3, "Plan-Generierung liefert zu wenige Schritte");
  record("Mission Engine: generierter Missionsplan", `${planGenerate.json.steps.length} Schritte, awaiting_confirmation`);

  const confirm2 = await http(`/api/missions/${mission2Id}/confirm`, { method: "POST", cookie });
  check(confirm2.status === 200, `Bestätigung Mission 2 liefert ${confirm2.status}`);
  const execNoModel = await http(`/api/missions/${mission2Id}/execute`, { method: "POST", cookie });
  check(execNoModel.status === 200 && execNoModel.json?.ok === true, `Ausführung ohne Modell liefert ${execNoModel.status}`);
  check(execNoModel.json?.missionStatus === "failed", `Erwartet failed ohne Modell, war ${execNoModel.json?.missionStatus}`);
  const detailNoModel = await http(`/api/missions/${mission2Id}`, { cookie });
  check(
    detailNoModel.json.steps.some((s) => s.status === "failed" && s.error_json?.code === "no_model"),
    "Kein ehrlicher no_model-Fehler am Schritt"
  );
  record("Mission Engine: ehrlicher Fehler ohne verbundenes Free-Modell", "failed/no_model");

  // --- Autonomiestufe ---
  const autonomyPatch = await http("/api/profile", {
    method: "PATCH",
    cookie,
    body: { autonomy_level: "assisted" },
  });
  check(autonomyPatch.status === 200, `Autonomie-PATCH liefert ${autonomyPatch.status}`);
  check(autonomyPatch.json?.profile?.autonomy_level === "assisted", "Autonomiestufe nicht gespeichert");
  const autonomyReset = await http("/api/profile", {
    method: "PATCH",
    cookie,
    body: { autonomy_level: "controlled" },
  });
  check(autonomyReset.status === 200 && autonomyReset.json?.profile?.autonomy_level === "controlled", "Autonomie-Reset fehlgeschlagen");
  record("Plattform: Autonomiestufe lesen/speichern", "assisted → controlled");

  // --- Benachrichtigungen ---
  const notifications = await http("/api/notifications", { cookie });
  check(notifications.status === 200 && Array.isArray(notifications.json?.notifications), "Benachrichtigungen GET fehlgeschlagen");
  check(
    notifications.json.notifications.some((n) => n.mission_id === missionId && n.kind === "mission_completed"),
    "Keine completions-Benachrichtigung zur Mission"
  );
  check(
    notifications.json.notifications.some((n) => n.kind === "approval_required"),
    "Keine Freigabe-Benachrichtigung vorhanden"
  );
  const notifRead = await http("/api/notifications", {
    method: "PATCH",
    cookie,
    body: {},
  });
  check(notifRead.status === 200 && notifRead.json?.ok === true, "Benachrichtigungen PATCH fehlgeschlagen");
  const notificationsAfter = await http("/api/notifications", { cookie });
  check(notificationsAfter.json?.unread_count === 0, "Ungelesene Benachrichtigungen nicht zurückgesetzt");
  record("Benachrichtigungen: erzeugt, gelistet, als gelesen markiert");

  // --- Missionen: Suche/Filter, Export, Feedback ---
  const filtered = await http(`/api/missions?q=E2E%20Ablauf&status=completed`, { cookie });
  check(filtered.status === 200, `Missionssuche liefert ${filtered.status}`);
  check(
    Array.isArray(filtered.json?.missions) &&
      filtered.json.missions.some((m) => m.id === missionId) &&
      filtered.json.missions.every((m) => m.status === "completed"),
    "Missionssuche/-filter unvollständig"
  );
  record("Missionen: Suche und Statusfilter");

  const exportMd = await http(`/api/missions/${missionId}/export?format=markdown`, { cookie });
  check(exportMd.status === 200 && exportMd.text.includes("# Mission:"), "Markdown-Export fehlerhaft");
  check((exportMd.headers.get("content-disposition") ?? "").includes("attachment"), "Export-Download-Header fehlt");
  const exportJson = await http(`/api/missions/${missionId}/export?format=json`, { cookie });
  check(exportJson.status === 200 && exportJson.json?.mission?.id === missionId, "JSON-Export fehlerhaft");
  record("Missionen: Export (Markdown + JSON)");

  const feedback = await http(`/api/missions/${missionId}/feedback`, {
    method: "POST",
    cookie,
    body: { rating: 4, notes: granularFeedback() },
  });
  check(feedback.status === 200 && feedback.json?.ok === true, `Feedback liefert ${feedback.status}`);
  const feedbackInvalid = await http(`/api/missions/${missionId}/feedback`, {
    method: "POST",
    cookie,
    body: { rating: 9 },
  });
  check(feedbackInvalid.status === 400, `Ungültiges Feedback liefert ${feedbackInvalid.status}`);
  record("Missionen: Feedback speichern/validieren");

  // --- Kosten, Modelle, Suche, Status ---
  const costs = await http("/api/costs", { cookie });
  check(costs.status === 200 && costs.json?.totals && Array.isArray(costs.json?.by_model), "Kosten-API fehlerhaft");
  record("Kostenübersicht: Aggregate geladen", `Aufrufe=${costs.json.totals.calls}`);

  const models = await http("/api/models", { cookie });
  check(models.status === 200 && Array.isArray(models.json?.models) && Array.isArray(models.json?.agents), "Modell-API fehlerhaft");
  check(models.json?.cost?.mode === "free_only", "Kostenmodus in Modell-API unerwartet");
  record("Modell-/Agentenvergleich: Katalog geladen", `${models.json.models.length} Modelle`);

  const search = await http("/api/search?q=E2E", { cookie });
  check(search.status === 200, `Suche liefert ${search.status}`);
  check(
    Array.isArray(search.json?.groups?.agents) || Array.isArray(search.json?.groups?.missions),
    "Suchgruppen fehlen"
  );
  const searchTooShort = await http("/api/search?q=E", { cookie });
  check(searchTooShort.status === 400, `Zu kurze Suche liefert ${searchTooShort.status}`);
  record("Plattformsuche: Treffer und Validierung");

  const status = await http("/api/status");
  check(status.status === 200 && status.json?.database?.connected === true, "Status-API ohne DB-Verbindung");
  check(Array.isArray(status.json?.database?.missing_migrations) && status.json.database.missing_migrations.length === 0, "Status meldet fehlende Migrationen");
  check(status.json?.cost?.paid_fallback_allowed === false, "Status: Paid-Fallback nicht gesperrt");
  record("Systemstatus: Datenbank, Migrationen, Kostenmodus", `Status=${status.json.status}`);

  // --- Vorlagen ---
  const templateCreate = await http("/api/templates", {
    method: "POST",
    cookie,
    body: {
      name: "E2E Vorlage",
      description: "Vorlage aus E2E",
      task_type: "automation",
      goal_template: "E2E Vorlagenziel",
      cost_mode: "free_only",
      source_mission_id: missionId,
      steps: [
        { title: "Vorlagenschritt", action_type: "analyze", instructions: "Analysiere den Kontext." },
      ],
    },
  });
  check(templateCreate.status === 201 && templateCreate.json?.template?.id, `Vorlage POST liefert ${templateCreate.status}`);
  const templateId = templateCreate.json.template.id;
  const templatesList = await http("/api/templates", { cookie });
  check(templatesList.status === 200 && templatesList.json?.templates?.some((t) => t.id === templateId), "Vorlage nicht in Liste");
  const templateApply = await http(`/api/templates/${templateId}/apply`, {
    method: "POST",
    cookie,
    body: {},
  });
  check(templateApply.status === 201 && templateApply.json?.mission?.id, `Vorlage anwenden liefert ${templateApply.status}`);
  check(templateApply.json?.steps?.length === 1, "Vorlage-Schritte nicht übernommen");
  const templateDelete = await http(`/api/templates/${templateId}`, { method: "DELETE", cookie });
  check(templateDelete.status === 200, `Vorlage löschen liefert ${templateDelete.status}`);
  record("Vorlagen: erstellen, anwenden, löschen");

  // --- Organisationen ---
  const orgCreate = await http("/api/organizations", {
    method: "POST",
    cookie,
    body: { name: "E2E Organisation" },
  });
  check(orgCreate.status === 201 && orgCreate.json?.organization?.id, `Organisation POST liefert ${orgCreate.status}`);
  const orgList = await http("/api/organizations", { cookie });
  check(orgList.status === 200 && orgList.json?.organizations?.some((o) => o.name === "E2E Organisation"), "Organisation nicht gelistet");
  record("Organisationen: erstellen und listen");

  // --- Kontoexport ---
  const accountExport = await http("/api/account/export", { cookie });
  check(accountExport.status === 200 && accountExport.json?.user?.id, "Kontoexport fehlerhaft");
  check(accountExport.json?.data?.missions?.some((m) => m.id === missionId), "Mission im Kontoexport missing");
  check(
    !JSON.stringify(accountExport.json?.data?.provider_connections ?? []).includes("api_key"),
    "Kontoexport enthält Provider-Schlüssel"
  );
  record("Konto: Datenexport enthält Kontodaten ohne Provider-Geheimnisse");

  // --- Lease/Job-Status nach Abschluss ---
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (serviceKey) {
    const leaseRes = await fetch(
      `${SB}/rest/v1/mission_leases?select=*&mission_id=eq.${missionId}`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    );
    const leaseRows = await leaseRes.json();
    check(Array.isArray(leaseRows) && leaseRows.length === 0, "Mission-Lease nach Abschluss nicht freigegeben");
    const jobRes = await fetch(
      `${SB}/rest/v1/execution_jobs?select=status&mission_id=eq.${missionId}`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    );
    const jobRows = await jobRes.json();
    check(Array.isArray(jobRows) && jobRows.some((j) => j.status === "completed"), "Ausführungsjob nicht als completed markiert");
    record("Mission Engine: Lease freigegeben, Job abgeschlossen");
  }

  // --- Learning Engine: Outcome Ledger, Strategies, Insights prüfen (VOR User-Löschung) ---
  // User-ID frühzeitig holen (aus auth-Cookie via Supabase)
  const { data: { user: authUser } } = await createServerClient(SB, ANON, {
    cookies: { getAll: () => cookie.split("; ").map(c => { const [k, ...v] = c.split("="); return { name: k, value: v.join("=") }; }), setAll: () => {} }
  }).auth.getUser();
  const e2eUserId = authUser?.id;
  check(e2eUserId, "User-ID für Learning-Checks nicht ermittelbar");

  if (serviceKey && e2eUserId) {
    const learningOutcomes = await fetch(
      `${SB}/rest/v1/learning_outcomes?select=*&mission_id=eq.${missionId}&order=revision.desc`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    ).then(r => r.json());
    console.log("Learning Outcomes (Mission 1):", JSON.stringify(learningOutcomes, null, 2));
    check(Array.isArray(learningOutcomes) && learningOutcomes.length > 0, "Kein Learning Outcome für abgeschlossene Mission 1 erfasst");
    check(learningOutcomes[0].success === true, "Learning Outcome success sollte true sein");
    check(learningOutcomes[0].strategy_variant === "custom" || ["fast", "balanced", "thorough", "parallel"].includes(learningOutcomes[0].strategy_variant), "Strategy variant sollte gültig sein");
    check(typeof learningOutcomes[0].quality_score === "number" || learningOutcomes[0].quality_score === null, "Quality Score sollte numerisch oder null sein");
    check(learningOutcomes[0].evidence_origin === "real_mission", "Evidence origin sollte real_mission sein");
    record("Learning Engine: Outcome Ledger erfasst", `variant=${learningOutcomes[0].strategy_variant}, revision=${learningOutcomes[0].revision}`);

    const learningStrategies = await fetch(
      `${SB}/rest/v1/learning_strategies?select=*&user_id=eq.${e2eUserId}`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    ).then(r => r.json());
    console.log("Learning Strategies:", JSON.stringify(learningStrategies, null, 2));
    check(Array.isArray(learningStrategies) && learningStrategies.length > 0, "Keine Learning Strategy registriert");
    record("Learning Engine: Strategy Registry befüllt", learningStrategies[0].strategy_key);

    const learningInsights = await fetch(
      `${SB}/rest/v1/learning_insights?select=*&user_id=eq.${e2eUserId}`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    ).then(r => r.json());
    console.log("Learning Insights:", JSON.stringify(learningInsights, null, 2));
    check(Array.isArray(learningInsights) && learningInsights.length > 0, "Kein Learning Insight erstellt");
    const observedFact = learningInsights.find(i => i.kind === "observed_fact");
    check(observedFact, "observed_fact Insight fehlt");
    record("Learning Engine: observed_fact Insight erstellt", observedFact.subject_key);

    // Feedback geben -> neue Revision im Ledger
    const feedback = await http(`/api/missions/${missionId}/feedback`, {
      method: "POST",
      cookie,
      body: { rating: 4, notes: "E2E Learning Feedback Test" },
    });
    check(feedback.status === 200 && feedback.json?.ok === true, `Feedback: ${feedback.status}`);
    check(feedback.json?.learning, "Feedback sollte Learning-Info zurückgeben");
    check(feedback.json.learning.revision > learningOutcomes[0].revision, "Feedback sollte neue Revision erzeugen");
    record("Learning Engine: Feedback-Revision im Ledger", `revision=${feedback.json.learning.revision}`);

    // Zweite Mission (failed) sollte auch im Ledger landen
    const learningOutcomes2 = await fetch(
      `${SB}/rest/v1/learning_outcomes?select=*&mission_id=eq.${mission2Id}&order=revision.desc`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    ).then(r => r.json());
    console.log("Learning Outcomes (Mission 2 failed):", JSON.stringify(learningOutcomes2, null, 2));
    check(Array.isArray(learningOutcomes2) && learningOutcomes2.length > 0, "Kein Learning Outcome für fehlgeschlagene Mission 2 erfasst");
    check(learningOutcomes2[0].success === false, "Learning Outcome success sollte false sein für failed Mission");
    check(learningOutcomes2[0].outcome_status === "failed", "Outcome status sollte failed sein");
    record("Learning Engine: Failed Mission im Ledger", `variant=${learningOutcomes2[0].strategy_variant}`);

    // Learning Dashboard API prüfen
    const dashboard = await http("/api/learning", { cookie });
    check(dashboard.status === 200, `Learning Dashboard: ${dashboard.status}`);
    check(typeof dashboard.json?.summary?.real_outcome_count === "number", "Dashboard summary fehlt");
    check(dashboard.json.summary.real_outcome_count >= 2, "Dashboard sollte mindestens 2 Outcomes zeigen");
    check(Array.isArray(dashboard.json.strategies) && dashboard.json.strategies.length > 0, "Dashboard strategies fehlen");
    check(Array.isArray(dashboard.json.insights) && dashboard.json.insights.length > 0, "Dashboard insights fehlen");
    check(dashboard.json.synthetic.included_in_product_metrics === false, "Synthetische Daten nicht in Produkt-Metriken");
    record("Learning Engine: Dashboard API funktional", `outcomes=${dashboard.json.summary.real_outcome_count}`);

    // Experiment Engine: synthetischer Benchmark
    const experiment = await http("/api/learning/experiments", {
      method: "POST",
      cookie,
      body: { task_class: "automation", complexity: "low", intent: "automation", candidate_variant: "thorough", baseline_variant: "balanced" },
    });
    check(experiment.status === 201, `Experiment: ${experiment.status}`);
    check(experiment.json?.experiment?.origin === "synthetic_benchmark", "Experiment origin sollte synthetic_benchmark sein");
    check(experiment.json?.experiment?.evidence_level === "simulated", "Evidence level sollte simulated sein");
    check(experiment.json?.safety?.no_external_actions === true, "No external actions Flag fehlt");
    check(experiment.json?.safety?.included_in_product_metrics === false, "Included in product metrics sollte false sein");
    check(experiment.json?.safety?.kind === "synthetic_benchmark", "Safety kind fehlt");
    record("Learning Engine: Synthetischer Benchmark", `cases=${experiment.json.result.case_count}, decision=${experiment.json.decision.decision}`);

    // Strategy Comparison API (muss gleiche Gruppe vergleichen)
    const strategiesForCompare = learningStrategies.filter(s => s.task_class === "automation" && s.complexity === "low" && s.intent === "automation");
    if (strategiesForCompare.length >= 2) {
      const compare = await http("/api/learning/compare", {
        method: "POST",
        cookie,
        body: { task_class: "automation", complexity: "low", intent: "automation", baseline_strategy_key: strategiesForCompare[0].strategy_key, candidate_strategy_key: strategiesForCompare[1].strategy_key },
      });
      check(compare.status === 200, `Compare: ${compare.status}`);
      check(compare.json?.comparison?.evidence_level === "measured", "Comparison evidence level sollte measured sein");
      check(compare.json?.comparison?.data_origin === "real", "Comparison data origin sollte real sein");
      record("Learning Engine: Strategy Comparison API", `verdict=${compare.json.comparison.verdict}`);
    }

    // Policy Controller: Candidate approve/rollback (nur wenn recommended candidate existiert)
    const candidates = await fetch(
      `${SB}/rest/v1/learning_candidates?select=*&user_id=eq.${e2eUserId}&status=eq.recommended`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    ).then(r => r.json());
    if (candidates.length > 0) {
      const cand = candidates[0];
      const approve = await http(`/api/learning/candidates/${cand.id}/approve`, { method: "POST", cookie, body: { confirm: true } });
      check(approve.status === 200, `Candidate approve: ${approve.status}`);
      check(approve.json?.candidate?.status === "approved_active", "Candidate sollte approved_active sein");
      check(approve.json?.safety?.explicit_confirmation === true, "Explicit confirmation Flag fehlt");
      record("Learning Engine: Candidate approviert", `variant=${approve.json.candidate.variant}`);

      // Rollback
      const rollback = await http(`/api/learning/candidates/${cand.id}/rollback`, { method: "POST", cookie, body: { reason: "E2E Test Rollback" } });
      check(rollback.status === 200, `Candidate rollback: ${rollback.status}`);
      check(rollback.json?.candidate?.status === "rolled_back", "Candidate sollte rolled_back sein");
      record("Learning Engine: Candidate zurückgerollt", rollback.json.message);
    }
  }

  // --- Kontolöschung (am Ende, löscht den E2E-Benutzer) ---
  // e2eUserId bereits oben für Learning-Checks ermittelt
  const e2eUserIdConfirm = accountExport.json.user.id;
  check(e2eUserIdConfirm === e2eUserId, "User-ID Inkonsistenz");
  const deleteBad = await http("/api/account/delete", {
    method: "POST",
    cookie,
    body: { confirm: "delete" },
  });
  check(deleteBad.status === 400, `Falsche Löschbestätigung liefert ${deleteBad.status}`);
  const deleteOk = await http("/api/account/delete", {
    method: "POST",
    cookie,
    body: { confirm: "DELETE" },
  });
  check(deleteOk.status === 200 && deleteOk.json?.deleted === true, `Kontolöschung liefert ${deleteOk.status}`);
  const afterDelete = await http("/api/profile", { cookie });
  check(afterDelete.status === 401, `Profil nach Kontolöschung liefert ${afterDelete.status}`);
  if (serviceKey) {
    const missionAfterDelete = await fetch(
      `${SB}/rest/v1/missions?select=id&user_id=eq.${e2eUserId}`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    );
    const missionRowsAfter = await missionAfterDelete.json();
    check(Array.isArray(missionRowsAfter) && missionRowsAfter.length === 0, "Missionen nach Kontolöschung nicht entfernt");
    const notifAfterDelete = await fetch(
      `${SB}/rest/v1/notifications?select=id&user_id=eq.${e2eUserId}`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    );
    const notifRowsAfter = await notifAfterDelete.json();
    check(Array.isArray(notifRowsAfter) && notifRowsAfter.length === 0, "Benachrichtigungen nach Kontolöschung nicht entfernt");
  }
  record("Konto: Löschung mit Bestätigung und Cascade");

  console.log(`\n${results.length} E2E-Prüfungen erfolgreich.`);
}

main().catch((error) => {
  console.error("E2E FEHLGESCHLAGEN:", error?.message ?? error);
  process.exit(1);
});
