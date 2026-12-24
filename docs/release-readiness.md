# Release Readiness – CTRLON.APP

Stand: 2026-12-23. Diese Checkliste trennt bestätigte lokale Befunde von
extern offenen Punkten. Nichts in diesem Dokument wurde auf einer produktiven
Datenbank oder Umgebung ausgeführt.

## 1. Funktionsumfang (lokal)

| Bereich | Umsetzung | Lokaler Stand |
| --- | --- | --- |
| Öffentliche Website | `/`, `/konzept`, `/funktionen`, `/beispiel`, `/kontakt`, `/login`, `/impressum`, `/datenschutz`, `not-found`, `error`, `robots`, `sitemap` | verifiziert |
| Waitlist & Kontakt | `POST /api/waitlist`, `POST /api/contact`, Tabellen `waitlist`, `contact_messages` mit RLS | verifiziert |
| Auth | Supabase Magic Link über `@supabase/ssr`, Schutz von `/app/*` und `/api/chat` über `src/proxy.ts` | verifiziert (Mailpit) |
| Command Center | Kennzahlen, letzte Missionen, Läufe/Logs, Navigation zu allen Bereichen | verifiziert |
| Mission Engine | Ziel → Plan → Bestätigung → Ausführung → Freigabe → Evaluation → Memory; Leases, Jobs, Retries, parallele Wellen | verifiziert |
| Agenten & Modelle | Eingebaute und eigene Agenten (mit Version), Modellvergleich, Kostenübersicht | verifiziert |
| Wissen & Memory | Wissensquellen, Suche, `.txt`/`.md`-Import im Formular, Mission Memory | verifiziert |
| Vorlagen | Anlegen, Anwenden, Löschen; „Als Vorlage speichern“ aus Mission | verifiziert |
| Benachrichtigungen | In-App-Hinweise bei Freigabe, Abschluss, Fehler; Header-Badge | verifiziert |
| Suche & Status | Plattformsuche, Systemstatus mit Migrationsprüfung | verifiziert |
| Einstellungen | Profil, Autonomiestufe, Regeln, Provider-Status, Organisationen, Kontoexport/-löschung | verifiziert |
| Export & Feedback | `GET /api/missions/[id]/export?format=markdown\|json`, `POST /api/missions/[id]/feedback` | verifiziert |

## 2. Sicherheit

- **RLS**: auf allen Tabellen aktiv; `waitlist` und `contact_messages` sind von
  `anon`/`authenticated` entzogen und nur über `service_role` erreichbar.
- **Serverseitige Kostenregeln**: `CTRLON_COST_MODE=free_only`,
  `CTRLON_ALLOW_PAID_FALLBACK=false`; `resolveEffectiveCostMode` erzwingt die
  Obergrenze, `user_approved_paid` wird bei `free_only` abgelehnt (422).
- **SSRF/DNS-Rebinding**: Custom-Provider werden über
  `src/lib/ai/egress.ts` vor dem Aufruf aufgelöst und gegen private/reservierte
  Netze geprüft; Redirects bei Custom-Providern sind verboten. Tests:
  `tests/security-release.test.mjs`.
- **Rate-Limiting**: DB-gestützt über RPC `ctrlon_rate_limit_hit`
  (`rate_limit_buckets`), Namespaces `mutation`, `execution`,
  `mission_mutation`, `chat`, `waitlist`, `contact`; In-Memory-Fallback, falls
  Migration oder Admin-Client fehlen.
- **Konto-Löschung**: `POST /api/account/delete` verlangt Bestätigung
  `"DELETE"`, löscht den Auth-Benutzer; alle fachlichen Tabellen hängen per
  `on delete cascade` an `auth.users`. Kontoexport unter
  `GET /api/account/export`.
- **Sicherheits-Header**: `next.config.ts` setzt `X-Content-Type-Options`,
  `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `HSTS` und
  `poweredByHeader: false`.
- **Strukturiertes Logging**: `src/lib/server/log.ts` (JSON-Zeilen, Redaktion
  sensibler Schlüssel), eingesetzt in Ausführungsjobs und Benachrichtigungen.
- **Ehrliche Fehlerzustände**: fehlende Migrationen liefern 503 mit
  `MIGRATION_REQUIRED_MESSAGE` statt 500; Modellverfügbarkeit wird nicht
  erfunden (`no_model`-Pfad im E2E geprüft).

## 3. Datenbank & Migrationen

Alle Migrationen in `supabase/migrations/` sind ausschließlich lokal angewendet:

1. `20261220000000_waitlist_table.sql`
2. `20261221000000_waitlist_rls.sql`
3. `20261221010000_missions_schema.sql`
4. `20261222010000_ai_core.sql`
5. `20261223000000_contact_messages.sql`
6. `20261224000000_production_core.sql`

Regel: Bestehende Migrationen werden nicht umgeschrieben; künftige Änderungen
kommen als neue idempotente Migration mit Zeitstempel > `20261224000000`.

## 4. Prüfungen (lokal)

- `npm test` – Unit-/Regressionstests inkl. Egress, Autonomie, Budget, Logging
- `npx tsc --noEmit`
- `npm run lint`
- `npm run build`
- `tests/e2e-local.mjs` gegen lokalen Dev-Server mit lokaler Supabase-Instanz

## 5. Extern noch nicht verbunden

- Produktive Supabase-Instanz (Projekt-URL, Keys, produktive Migrationen)
- Echte Provider-Schlüssel für freie Modelle (`APINEX_API_KEY`,
  `AI_GATEWAY_API_KEY`, `OPENROUTER_API_KEY`); lokal leer, daher nur
  Tool-Schritte und ehrlicher `no_model`-Pfad verifiziert
- Resend-Versand für Waitlist/Kontakt-Hinweise (lokal `RESEND_API_KEY` leer)
- Domain/DNS, Monitoring, Backups, Error-Tracking

## 6. Produktiv nicht freigegeben

- Anwenden der Migrationen auf eine produktive Datenbank
- Deployment (Vercel o. ä.)
- Echte E-Mails an Nutzer
- Kostenpflichtige Modellaufrufe oder Paid-Fallbacks
- Änderungen an den Rechtstexten (Impressum/Datenschutz)

## 7. Offene Punkte vor Produktivstart

1. Datenschutzerklärung um Kontaktformular, Missionen/Memory, Provider,
   Audit/Nutzung und Aufbewahrung/Löschung ergänzen (Vorschlag:
   `docs/datenschutz-aenderungen.md`), juristische Prüfung einholen.
2. Produktive Migrationen nach separater Freigabe anwenden und
   `GET /api/status` prüfen.
3. Provider-Keys und Resend nur nach Freigabe setzen; danach echten
   Modellaufruf- und Mailtest durchführen.
4. Content-Security-Policy, Backups und Monitoring festlegen.
5. E2E-/Rate-Limit-Buckets vor Produktivtests nicht aus lokalen Daten
   übernehmen.
