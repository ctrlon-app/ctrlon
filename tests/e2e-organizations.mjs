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
  const userEmail = `e2e-org-${Date.now()}@example.com`;
  const cookie = await signInViaMagicLink(userEmail);
  log("Login erfolgreich");

  // Create organization
  const create = await http("/api/organizations", { method: "POST", cookie, body: { name: "E2E Test Org" } });
  check(create.status === 201 && create.json?.organization?.id, "Org create failed");
  const orgId = create.json.organization.id;
  log("Organization created", orgId);

  // List organizations
  const list = await http("/api/organizations", { cookie });
  check(list.status === 200 && Array.isArray(list.json?.organizations), "Org list failed");
  check(list.json.organizations.some(o => o.id === orgId), "Created org not in list");
  log("Organization listed");

  // Get organization details
  const detail = await http(`/api/organizations/${orgId}`, { cookie });
  check(detail.status === 200 && detail.json?.organization?.id === orgId, "Org detail failed");
  check(Array.isArray(detail.json.organization.members), "Members missing");
  log("Organization detail loaded", detail.json.organization.members.length + " member(s)");

  // Invite member (need another user)
  const user2Email = `e2e-org-user2-${Date.now()}@example.com`;
  const cookie2 = await signInViaMagicLink(user2Email);
  log("User 2 login successful");

  // User 2 tries to access org (should fail - not a member)
  const unauthorized = await http(`/api/organizations/${orgId}`, { cookie: cookie2 });
  check(unauthorized.status === 403, "Non-member should get 403");
  log("Non-member correctly denied access");

  // Back to owner - invite user 2
  const invite = await http(`/api/organizations/${orgId}/members`, { method: "POST", cookie, body: { email: user2Email, role: "admin" } });
  check(invite.status === 201 && invite.json?.member?.user_id, "Invite failed");
  log("Member invited as admin", invite.json.member.user_id);

  // User 2 can now access
  const authorized = await http(`/api/organizations/${orgId}`, { cookie: cookie2 });
  check(authorized.status === 200 && authorized.json?.organization?.id === orgId, "Invited member should have access");
  check(authorized.json.organization.members.some(m => m.user_id === invite.json.member.user_id && m.role === "admin"), "Member role should be admin");
  log("Invited member can access org with admin role");

  // Owner updates member role to member
  const updateRole = await http(`/api/organizations/${orgId}/members/${invite.json.member.user_id}`, { method: "PATCH", cookie, body: { role: "member" } });
  check(updateRole.status === 200 && updateRole.json?.member?.role === "member", "Role update failed");
  log("Member role updated to member");

  // Owner removes member
  const remove = await http(`/api/organizations/${orgId}/members/${invite.json.member.user_id}`, { method: "DELETE", cookie });
  check(remove.status === 200 && remove.json?.removed === true, "Remove failed");
  log("Member removed");

  // User 2 should no longer have access
  const noAccess = await http(`/api/organizations/${orgId}`, { cookie: cookie2 });
  check(noAccess.status === 403, "Removed member should lose access");
  log("Removed member correctly denied access");

  // Update organization name
  const update = await http(`/api/organizations/${orgId}`, { method: "PATCH", cookie, body: { name: "E2E Test Org Updated" } });
  check(update.status === 200 && update.json?.organization?.name === "E2E Test Org Updated", "Update failed");
  log("Organization name updated");

  // Delete organization
  const del = await http(`/api/organizations/${orgId}`, { method: "DELETE", cookie });
  check(del.status === 200 && del.json?.deleted === true, "Delete failed");
  log("Organization deleted");

  // Verify deleted
  const gone = await http(`/api/organizations/${orgId}`, { cookie });
  check(gone.status === 404, "Deleted org should not be found");
  log("Deleted organization no longer accessible");

  console.log("\n✅ All organization E2E tests passed!");
}

main().catch(e => { console.error("FEHLER:", e.message); process.exit(1); });