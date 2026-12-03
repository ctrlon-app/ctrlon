# CTRLON Auth-Integration

## Enthalten

- Anmeldung mit E-Mail und Passwort
- Registrierung mit E-Mail-Bestätigung
- Google OAuth
- Passwort vergessen und zurücksetzen
- Supabase SSR-Sitzungen über Cookies
- Schutz des Bereichs `/app`
- Profil-Tabelle mit Row Level Security
- Die bestehende Warteliste bleibt unverändert

## 1. Umgebungsvariablen

In `.env.local` (lokal) bzw. in den Environment Variables des Deployments eintragen:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (alternativ `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`)
- `SUPABASE_SERVICE_ROLE_KEY` (nur serverseitig, bestehende Wartelistenfunktion)

`.env.example` dient als Vorlage. Echte Schlüssel nicht committen und nicht im Browser-Code verwenden.

## 2. SQL-Migration ausführen

Supabase Dashboard öffnen → SQL Editor → New query.
Den vollständigen Inhalt von `supabase/migrations/202612020001_auth_profiles.sql` einfügen und ausführen.

Die Migration erstellt nur `public.profiles`, Richtlinien und Trigger. `public.waitlist` wird nicht verändert.

## 3. Supabase Auth konfigurieren

Supabase Dashboard → Authentication → URL Configuration:

- Site URL: `https://www.ctrlon.app`
- Redirect URL: `https://www.ctrlon.app/auth/callback`
- Redirect URL für lokale Entwicklung: `http://localhost:3000/auth/callback`

Google Provider muss aktiviert sein. Die Google OAuth Client ID und das Client Secret gehören in die Supabase Provider-Konfiguration, nicht in den Quellcode.

Bei Google OAuth muss die von Supabase angezeigte Callback-URL als autorisierte Redirect URI im Google Cloud OAuth Client hinterlegt sein. Für den aktuellen Supabase-Projektstand war dies:
`https://blggstwhifsrheuqzmpe.supabase.co/auth/v1/callback`

Wenn sich Projekt-URL oder Projekt-Referenz geändert hat, gilt ausschließlich die Callback-URL, die Supabase aktuell im Dashboard anzeigt.

## 4. E-Mail-Bestätigung

Supabase → Authentication → Providers → Email:
- Email provider aktivieren.
- Für produktive Nutzung E-Mail-Bestätigung aktiviert lassen.
- E-Mail-Vorlage prüfen; Links müssen zur Supabase-URL-Konfiguration passen.

Google OAuth in Googles OAuth Consent Screen muss für externe Nutzer aus dem Testmodus genommen und ggf. verifiziert werden, bevor beliebige Nutzer sich anmelden können.

## 5. Start und Build

Im Codespace:

```bash
npm install
npm run lint
npm run build
```

Dann lokal starten:

```bash
npm run dev
```

Routen:
- `/anmelden`
- `/registrieren`
- `/passwort-vergessen`
- `/passwort-zuruecksetzen`
- `/app` (geschützt)

## 6. Sicherheitsgrenzen / Hinweise

- Die bestehende Admin-Datei `src/lib/supabase.ts` bleibt serverseitig und ist nicht im Client eingebunden.
- `SUPABASE_SERVICE_ROLE_KEY` darf niemals als `NEXT_PUBLIC_...` Variable gesetzt werden.
- Die SQL-Migration muss vor dem produktiven Einsatz ausgeführt werden.
- Diese Integration implementiert Authentifizierung und einen geschützten Startbereich. Sie implementiert noch keine Mission Engine, Abrechnung, Rollenverwaltung oder Team-Mandantenfähigkeit.
- Das Paket wurde aus dem bereitgestellten Codespace-ZIP erstellt. Ein Build mit den echten Supabase-Umgebungsvariablen und ein Live-OAuth-Test konnten hier nicht ausgeführt werden.
