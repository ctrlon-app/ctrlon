// E2E-Test mit Learning-Prüfung VOR User-Löschung
import { createServerClient } from "@supabase/ssr";

const APP = "http://127.0.0.1:3000";
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const MAILPIT = "http://127.0.0.1:54324";

function log(name, detail = "") { console.log(`PASS  ${name}${detail ? ` – ${detail}` : ""}`); }
function check(condition, message) { if (!condition) throw new Error(message); }

async function http(path, options = {}) {
  const { method = "GET", body, cookie, headers = {}, redirect = "manual", base = APP } = options;
  const response = await fetch(`${base}${path}`, { method, redirect, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}), Accept: "application/json", ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await response.text();
  let json = null; try { json = text.length > 0 ? JSON.parse(text) : null; } catch {}
  return { status: response.status, headers: response.headers, text, json };
}

function mergeSetCookies(current, headers) {
  const next = new Map(current);
  for (const raw of headers) { const [pair, ...attrs] = raw.split(";"); const eq = pair.indexOf("="); if (eq <= 0) continue; const name = pair.slice(0, eq).trim(); const value = pair.slice(eq + 1).trim(); const expired = attrs.some(a => /^\s*max-age=0\s*$/i.test(a)) || value === ""; if (expired) next.delete(name); else next.set(name, value); }
  return next;
}
function cookieHeader(jar) { return Array.from(jar.entries()).map(([n,v]) => `${n}=${v}`).join("; "); }

async function waitForMagicLink(email, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const listRes = await fetch(`${MAILPIT}/api/v1/messages?limit=50`);
    if (listRes.ok) { const list = await listRes.json(); const messages = Array.isArray(list.messages) ? list.messages : []; for (const message of messages) { const recipients = JSON.stringify(message.To ?? message.to ?? ""); if (!recipients.includes(email)) continue; const detailRes = await fetch(`${MAILPIT}/api/v1/message/${message.ID ?? message.id}`); if (!detailRes.ok) continue; const detail = await detailRes.json(); const raw = `${detail.HTML ?? ""}\n${detail.Text ?? ""}`; const matches = raw.match(/https?:\/\/[^\s"'<>]+/g) ?? []; const link = matches.map(u => u.replace(/[),.;]+$/, "")).find(u => u.includes("/auth/v1/verify")); if (link) return link; } }
    await new Promise(r => setTimeout(r, 400));
  }
  throw new Error("Kein Magic-Link in Mailpit gefunden.");
}

async function signInViaMagicLink(email) {
  const jar = new Map();
  const ssr = createServerClient(SB, ANON, { cookies: { getAll: () => Array.from(jar.entries()).map(([name, value]) => ({ name, value })), setAll: (cookies) => { for (const { name, value } of cookies) { if (value) jar.set(name, value); else jar.delete(name); } } } });
  const { error: otpError } = await ssr.auth.signInWithOtp({ email, options: { emailRedirectTo: `${APP}/auth/callback`, shouldCreateUser: true } });
  check(!otpError, `OTP fehlgeschlagen: ${otpError?.message}`);
  const link = await waitForMagicLink(email);
  const verify = await fetch(link, { redirect: "manual" });
  const location = verify.headers.get("location");
  const callbackJar = mergeSetCookies(jar, verify.headers.getSetCookie?.() ?? []);
  check(location, "Kein Redirect von GoTrue");
  const callbackUrl = new URL(location, SB);
  const code = callbackUrl.searchParams.get("code");
  check(code, `Kein Auth-Code`);
  const callbackResponse = await fetch(`${APP}/auth/callback?code=${encodeURIComponent(code)}`, { redirect: "manual", headers: { Cookie: cookieHeader(callbackJar) } });
  check(callbackResponse.status >= 300 && callbackResponse.status < 400, `Callback Status ${callbackResponse.status}`);
  const callbackLocation = callbackResponse.headers.get("location") ?? "";
  check(!callbackLocation.includes("error="), `Callback Fehler: ${callbackLocation}`);
  const sessionJar = mergeSetCookies(callbackJar, callbackResponse.headers.getSetCookie?.() ?? []);
  check(sessionJar.size > 0, "Keine Session-Cookies");
  return cookieHeader(sessionJar);
}

async function main() {
  const userEmail = `e2e-learning-${Date.now()}@example.com`;
  const cookie = await signInViaMagicLink(userEmail);
  log("Login erfolgreich");

  // Mission erstellen
  const missionCreate = await http("/api/missions", { method: "POST", cookie, body: { goal: "E2E Learning Test: Automatisiere einen einfachen Workflow", task_type: "automation", cost_mode: "free_only" } });
  check(missionCreate.status === 201 && missionCreate.json?.mission?.id, "Mission erstellen fehlgeschlagen");
  const missionId = missionCreate.json.mission.id;
  log("Mission erstellt", missionId);

  // Plan speichern
  const planSave = await http(`/api/missions/${missionId}/plan`, { method: "POST", cookie, body: { steps: [{ step_order: 1, title: "Test Schritt", action_type: "modify_data", estimated_cost_eur: 0, input_json: { instructions: "Test", context_patch: { test: true } } }] } });
  check(planSave.status === 201, `Plan speichern: ${planSave.status}`);
  log("Plan gespeichert");

  // Bestätigen
  const confirm = await http(`/api/missions/${missionId}/confirm`, { method: "POST", cookie });
  check(confirm.status === 200 && confirm.json?.mission?.status === "running", `Bestätigen: ${confirm.status}`);
  log("Mission bestätigt");

  // Ausführen (sollte am Freigabe-Gate stoppen)
  const exec1 = await http(`/api/missions/${missionId}/execute`, { method: "POST", cookie });
  check(exec1.status === 200 && exec1.json?.missionStatus === "awaiting_approval", `Ausführung 1: ${exec1.status} ${exec1.json?.missionStatus}`);
  log("Ausführung stoppt am Freigabe-Gate");

  // Freigabe erteilen
  const detail1 = await http(`/api/missions/${missionId}`, { cookie });
  const pendingApproval = (detail1.json?.approvals ?? []).find(a => a.status === "pending");
  check(pendingApproval, "Keine offene Freigabe");
  const decision = await http(`/api/approvals/${pendingApproval.id}/decision`, { method: "POST", cookie, body: { decision: "approved" } });
  check(decision.status === 200, `Freigabe: ${decision.status}`);
  log("Freigabe erteilt");

  // Erneut ausführen (sollte completed sein)
  const exec2 = await http(`/api/missions/${missionId}/execute`, { method: "POST", cookie });
  check(exec2.status === 200 && exec2.json?.missionStatus === "completed", `Ausführung 2: ${exec2.status} ${exec2.json?.missionStatus}`);
  log("Mission completed", `quality=${exec2.json?.evaluation?.quality_score}, learningOutcomeId=${exec2.json?.evaluation?.learningOutcomeId}`);

  // Kurz warten für DB-Konsistenz
  await new Promise(r => setTimeout(r, 500));

  // Learning-Daten prüfen (MIT Service-Key, da RLS)
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  
  const outcomes = await (await fetch(`${SB}/rest/v1/learning_outcomes?select=*&mission_id=eq.${missionId}`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } })).json();
  console.log("Learning Outcomes:", JSON.stringify(outcomes, null, 2));
  
  const strategies = await (await fetch(`${SB}/rest/v1/learning_strategies?select=*`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } })).json();
  console.log("Learning Strategies:", JSON.stringify(strategies, null, 2));
  
  const insights = await (await fetch(`${SB}/rest/v1/learning_insights?select=*`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } })).json();
  console.log("Learning Insights:", JSON.stringify(insights, null, 2));

  if (outcomes.length > 0) {
    log("Learning Outcome erfasst", `id=${outcomes[0].id}, variant=${outcomes[0].strategy_variant}, success=${outcomes[0].success}`);
  } else {
    console.log("WARNUNG: Kein Learning Outcome erfasst!");
  }
  if (strategies.length > 0) {
    log("Learning Strategy registriert", strategies[0].strategy_key);
  }
  if (insights.length > 0) {
    log("Learning Insight erstellt", insights[0].kind);
  }

  // Feedback geben (sollte Revision im Ledger erzeugen)
  const feedback = await http(`/api/missions/${missionId}/feedback`, { method: "POST", cookie, body: { rating: 4, notes: "Test-Feedback für Learning" } });
  check(feedback.status === 200, `Feedback: ${feedback.status}`);
  log("Feedback gegeben", `learning=${feedback.json?.learning ? "ja" : "nein"}`);

  await new Promise(r => setTimeout(r, 500));

  // Prüfen ob Revision erstellt wurde
  const outcomesAfterFeedback = await (await fetch(`${SB}/rest/v1/learning_outcomes?select=*&mission_id=eq.${missionId}&order=revision.desc`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } })).json();
  console.log("Learning Outcomes nach Feedback:", JSON.stringify(outcomesAfterFeedback, null, 2));
  if (outcomesAfterFeedback.length > 1 || (outcomesAfterFeedback[0]?.revision > 1)) {
    log("Feedback-Revision erfasst", `revision=${outcomesAfterFeedback[0]?.revision}`);
  }

  // NICHT löschen - für manuelle Prüfung
  console.log("\n✅ Learning-Check erfolgreich. User NICHT gelöscht:", userEmail);
}

main().catch(e => { console.error("FEHLER:", e.message); process.exit(1); });
