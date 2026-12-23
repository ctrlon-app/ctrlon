# CTRLON – Control Your AI.

CTRLON ist die Kommandozentrale für alle KI: Modelle, Agenten, Wissen,
Workflows und Tools an einem Ort – transparent, nachvollziehbar und unter
deiner Kontrolle.

Verbindliche Produkt- und Designvorgaben: [`docs/produkt.md`](docs/produkt.md),
[`docs/positionierung.md`](docs/positionierung.md), [`docs/CI.md`](docs/CI.md).

## Tech-Stack

- Next.js 16 (App Router, Turbopack, Cache Components) + React 19
- TypeScript, Tailwind CSS 4
- Supabase (Auth, Postgres, RLS) über `@supabase/ssr` / `@supabase/supabase-js`
- Zod für Eingabevalidierung, Vercel AI SDK für den Chat

## Öffentliche Website

| Route | Inhalt |
| --- | --- |
| `/` | Startseite mit Warteliste |
| `/konzept` | Produktkonzept, Abgrenzung, Modellunabhängigkeit, Kontrolle |
| `/funktionen` | Kernfunktionen und Plattformbereiche |
| `/beispiel` | Beispielhafter Missionsablauf |
| `/kontakt` | Kontaktformular und `hello@ctrlon.app` |
| `/login` | Anmeldung per Magic Link |
| `/impressum`, `/datenschutz` | Rechtstexte (unverändert) |

Gemeinsame öffentliche Komponenten: `src/components/PublicPageShell.tsx`,
`SiteNav.tsx`, `SiteFooter.tsx`, `BrandLogo.tsx`. SEO über `src/app/layout.tsx`,
`robots.ts`, `sitemap.ts` sowie Seitentitel je Route.

## Angemeldeter Bereich

| Route | Inhalt |
| --- | --- |
| `/app` | Chat (Modellwahl serverseitig auf freie Modelle begrenzt) |
| `/app/command-center` | Kommandozentrale: Kennzahlen, letzte Missionen, Logs, Learning-Zusammenfassung |
| `/app/learning` | Learning Engine: Outcome Ledger, Strategievergleich, synthetische Experimente, Kandidatenfreigabe/-rollback, Learning Memory |
| `/app/missions` | Mission Engine: Ziel → Plan → Bestätigung → Ausführung → Freigabe → Ergebnis → Evaluation |
| `/app/agents` | Eingebaute Rollen und eigene Agenten |
| `/app/knowledge` | Wissen, Dateiimport (.txt/.md), Suche und Mission Memory |
| `/app/templates` | Wiederverwendbare Missionsvorlagen anlegen und anwenden |
| `/app/costs` | Kostenübersicht je Modell, Tag und Mission |
| `/app/models` | Modell- und Agentenvergleich mit Nutzungswerten |
| `/app/notifications` | In-App-Benachrichtigungen (Freigaben, Missionen) |
| `/app/search` | Plattformsuche über Missionen, Wissen, Memory, Agenten, Vorlagen |
| `/app/status` | Systemstatus: Datenbank, Migrationen, Provider, Kostenmodus |
| `/app/settings` | Profil, Autonomiestufe, Regeln, Provider, Organisationen, Kontoexport/-löschung |

Der Zugriff auf `/app/*` und `/api/chat` wird über `src/proxy.ts` geschützt.

## Lokale Supabase-Integration

Voraussetzungen: Docker, Supabase CLI, Node.js.

```bash
supabase start
supabase status
```

`supabase start` wendet alle Migrationen aus `supabase/migrations/` auf die
lokale Instanz an (`supabase/config.toml`). Lokale Dienste:

- API: `http://127.0.0.1:54321`
- DB: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`
- Studio: `http://127.0.0.1:54323`
- Mailpit (Test-Mails): `http://127.0.0.1:54324`

Migrationen (nur lokal angewendet, nicht auf eine produktive DB gepusht):

1. `20261220000000_waitlist_table.sql` – Basistabelle `public.waitlist`
2. `20261221000000_waitlist_rls.sql` – RLS/Grants für `waitlist`
3. `20261221010000_missions_schema.sql` – Missionen, Schritte, Freigaben, Regeln, Audit
4. `20261222010000_ai_core.sql` – Profile, Agenten, Provider, Runs, Logs, Wissen, Memory
5. `20261223000000_contact_messages.sql` – Tabelle `contact_messages` mit RLS
6. `20261224000000_production_core.sql` – Produktionskern: verteiltes
   Rate-Limiting (`rate_limit_buckets`, RPC `ctrlon_rate_limit_hit`),
   Missions-Leases und Ausführungsjobs, transaktionale Plan-Speicherung
   (`ctrlon_save_plan`), `mission_templates`, `notifications`,
   `profiles.autonomy_level`, `agents.version` samt RLS/Grants
7. `20261225000000_learning_engine.sql` – Learning Engine: Outcome Ledger
   (`learning_outcomes`), Strategie-Registry, Experimente, Learning Memory
   (`learning_insights`), Policy Controller (`learning_candidates`) samt
   RLS/Grants (append-only für `authenticated`, Schreiben nur via `service_role`)

Nachträglich angewendete Migrationen lassen sich lokal mit
`supabase migration up` einspielen. Bestehende Migrationen werden nicht
umgeschrieben; neue Änderungen kommen als weitere idempotente Migrationen dazu.

### API-Überblick (angemeldet)

- `GET/POST /api/missions` (Suche `q`, Filter `status`, `limit`, `offset`),
  `GET /api/missions/[id]` (Detail), `GET /api/missions/[id]/export?format=markdown|json`,
  `POST /api/missions/[id]/feedback`
- `GET/POST /api/templates`, `GET/PATCH/DELETE /api/templates/[id]`,
  `POST /api/templates/[id]/apply`
- `GET/PATCH /api/notifications`
- `GET /api/costs`, `GET /api/models`, `GET /api/search?q=…`, `GET /api/status`
- `GET /api/account/export`, `POST /api/account/delete`,
  `GET/POST /api/organizations`
- `POST /api/missions/[id]/execute` nutzt Lease + Ausführungsjob, setzt
  hängengebliebene Schritte zurück und schützt vor Doppelausführung
- Learning Engine: `GET /api/learning`, `POST /api/learning/experiments`,
  `POST /api/learning/compare`,
  `POST /api/learning/candidates/[id]/approve` (explizite Nutzerfreigabe),
  `POST /api/learning/candidates/[id]/rollback`; Details in
  [`docs/learning-engine.md`](docs/learning-engine.md)

Learning Engine: [`docs/learning-engine.md`](docs/learning-engine.md).
Release-Checkliste: [`docs/release-readiness.md`](docs/release-readiness.md).
Vorgeschlagene Datenschutz-Ergänzungen (Rechtstexte bewusst unverändert):
[`docs/datenschutz-aenderungen.md`](docs/datenschutz-aenderungen.md).

### Umgebungsvariablen

Die App liest folgende Variablen (Werte nicht einchecken; `.env.local` bleibt
lokal):

| Variable | Zweck |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase-URL (lokal `http://127.0.0.1:54321`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Öffentlicher Supabase-Key |
| `SUPABASE_SERVICE_ROLE_KEY` | Nur serverseitig für Waitlist/Kontakt/Admin-Zugriffe |
| `NEXT_PUBLIC_FOUNDING_LIMIT` | Optional: Anzahl Founding-Member-Plätze |
| `RESEND_API_KEY` | Optional: E-Mail-Versand (Waitlist/Start, Kontakt-Hinweis, `send_email`) |
| `MAIL_FROM` | Optional: Absenderadresse für Resend |
| `CTRLON_COST_MODE` | Serverseitige Kosten-Obergrenze, z. B. `free_only` |
| `CTRLON_ALLOW_PAID_FALLBACK` | Serverseitige Sperre für Bezahl-Fallbacks, z. B. `false` |
| `APINEX_API_KEY`, `AI_GATEWAY_API_KEY`, `OPENROUTER_API_KEY` | Optionale Provider-Schlüssel für freie Modelle |

## Entwicklung & Prüfung

```bash
npm run dev      # lokaler Dev-Server (Port 3000)
npm run build    # Produktions-Build
npm run lint     # ESLint
npx tsc --noEmit # TypeScript-Prüfung
npm test         # Unit-/Regressionstests (node:test)
```

### Lokaler End-to-End-Test

`tests/e2e-local.mjs` prüft gegen eine laufende lokale App + lokale
Supabase-Instanz (inkl. Magic Link über Mailpit, Mission Engine mit
Freigabe-Gate, Evaluation, Mission Memory, Waitlist, Kontaktformular und RLS):

```bash
eval "$(supabase status -o env | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=')"
export NEXT_PUBLIC_SUPABASE_URL="$API_URL" \
  NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY" \
  SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" \
  E2E_APP_URL=http://127.0.0.1:3000
node tests/e2e-local.mjs
```

Der Dev-Server muss dafür mit denselben lokalen Supabase-Werten und
`CTRLON_COST_MODE=free_only`, `CTRLON_ALLOW_PAID_FALLBACK=false` laufen;
`RESEND_API_KEY` sollte lokal leer sein, damit keine echten Mails versendet
werden. Die Rate-Limits werden DB-seitig in `rate_limit_buckets` gezählt;
wiederholte E2E-Läufe verbrauchen daher Buckets für `waitlist`/`contact` pro
IP. Bei Bedarf die Test-Buckets in der lokalen DB leeren (nur lokal, mit
Freigabe) oder die E2E-Werte anpassen.

## Sicherheit & Kostenregeln

- RLS ist auf allen Tabellen aktiv; `waitlist` und `contact_messages` sind
  vollständig von `anon`/`authenticated` entzogen und nur über `service_role`
  in den Routen erreichbar.
- `resolveEffectiveCostMode` (`src/lib/ai/pricing.ts`) setzt die
  Server-Konfiguration als harte Obergrenze durch; `user_approved_paid` wird bei
  `free_only` abgelehnt.
- Kritische Aktionen (`modify_data`, `send_email`, `paid_service`,
  `enable_integration`) sind immer freigabepflichtig.
- Autonomiestufen (`profiles.autonomy_level`): `assisted` macht jeden Schritt
  freigabepflichtig, `controlled` (Default) nutzt die bestehenden Gates,
  `extended` lockert Approval-Policies nur für risikoarme Aktionen – kritische
  Aktionen sowie Datenschutz- und Kostenregeln bleiben verbindlich.
- Missionsweite Kostenlimits (`maxCostEurPerMission`) werden über die Summe
  bereits aufgezeichneter `usage_costs` plus geschätzter Schrittkosten geprüft.
- Rate-Limits sind DB-gestützt über die RPC `ctrlon_rate_limit_hit`
  (Namespace-basiert, u. a. `mutation`, `execution`, `mission_mutation`,
  `chat`, `waitlist`, `contact`) mit In-Memory-Fallback, falls Migration oder
  Admin-Client fehlen.
- Custom-Provider-URLs werden vor Aufrufen per DNS gegen private/reservierte
  IP-Bereiche geprüft; Redirects sind dort verboten (SSRF-/DNS-Rebinding-Schutz).
- Sicherheits-Header und `poweredByHeader: false` sind in `next.config.ts`
  gesetzt; strukturiertes JSON-Logging mit Redaktion sensibler Schlüssel liegt
  in `src/lib/server/log.ts`.
- Missionsausführung: persistente `execution_jobs`, exklusive `mission_leases`
  mit Heartbeat, Wiederaufnahme hängengebliebener Schritte, begrenzte Retries
  bei wiederholbaren Modellfehlern und parallele Ausführung unabhängiger
  Low-Risk-Modellschritte je Welle.

## Status

- Lokal integriert und getestet (Supabase lokal, E2E, Unit-Tests, Build).
- Keine produktive Datenbank, kein Deployment und keine E-Mail-/Provider-
  Aufrufe ohne ausdrückliche Freigabe.
- Extern noch nicht verbunden: produktive Supabase-Instanz, echte Provider-Keys
  (freie Modelle) und Resend-Versand.
- Produktiv nicht freigegeben: Migrationen auf produktiver DB, Deployment,
  echte E-Mails, kostenpflichtige Modellaufrufe.
- Offene Punkte: Datenschutzerklärung um Kontaktformular, Missionen/Memory,
  Provider, Audit/Nutzung und Aufbewahrung/Löschung ergänzen (Vorschläge in
  `docs/datenschutz-aenderungen.md`), produktive Migrationen und Deployment
  erfordern separate Freigabe.
