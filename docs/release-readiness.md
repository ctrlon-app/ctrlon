# Release Readiness – CTRLON.APP

Stand: 2026-12-24. Dieses Dokument trennt produktiv verifizierte Punkte von
noch offenen Freigaben. Die produktive Datenbank und die bestehende Domain
wurden aktualisiert. Ein vollständiger fachlicher End-to-End-Abnahmetest steht
noch aus.

## 1. Funktionsumfang

Die Anwendung enthält Website, Waitlist, Kontaktformular, Auth, Command Center,
Mission Engine, Agenten, Modelle, Wissen/Memory, Vorlagen, Benachrichtigungen,
Suche, Status, Einstellungen, Organisationen, Export und Feedback. Die
ursprüngliche lokale Funktionsprüfung ist in den vorherigen Abschnitten der
Git-Historie dokumentiert. Produktive API- und Datenbankprüfungen sind unten
getrennt aufgeführt.

## 2. Sicherheit

- **Kostenobergrenze:** Produktion ist auf
  `CTRLON_COST_MODE=free_only` und
  `CTRLON_ALLOW_PAID_FALLBACK=false` konfiguriert. Der Gateway prüft
  Kostenmodus und Freigabe jetzt vor Provider-Key- und Netzwerkprüfungen.
- **SSRF/DNS-Rebinding:** Custom-Provider werden über
  `src/lib/ai/egress.ts` geprüft; private/reservierte Ziele und Redirects
  werden blockiert.
- **RLS:** RLS ist auf allen 36 öffentlichen Tabellen aktiv. Waitlist und
  Kontaktanfragen sind ausschließlich serverseitig über `service_role`
  erreichbar. Die Mandanten-Policies für Missionen, Schritte und Agenten
  wurden auf doppelte, teils widersprüchliche Regeln geprüft.
- **Rate-Limiting:** Datenbankgestützt über `ctrlon_rate_limit_hit`;
  Fallback bleibt vorhanden, falls Admin-Client oder Migration fehlen.
- **Logging:** `src/lib/server/log.ts` redigiert sensible Schlüssel.
- **Offener Security-Hinweis:** Supabase meldet weiterhin deaktivierten
  Schutz gegen kompromittierte Passwörter. Die Einstellung konnte über die
  verfügbare Projektverbindung nicht geändert werden.
- **Bewusst verbleibende SECURITY DEFINER-Funktionen:** Zwei
  Mission-Job-Funktionen bleiben für authentifizierte Nutzer aufrufbar.
  Beide prüfen Anmeldung und Missionseigentümerschaft. Die
  Organisations-Helfer liegen jetzt im nicht exponierten Schema `private`;
  die öffentliche Admin-Prüfung ist ausschließlich für `service_role`
  ausführbar und erhält die serverseitig verifizierte User-ID.

## 3. Produktive Datenbank

Produktiv ist das Supabase-Projekt `ctrlon` (Region `eu-west-1`). Die
Schemaerweiterungen wurden in versionierten Migrationen ausgeführt. Die
Migrationen sind im Repository unter `supabase/migrations/` dokumentiert.
Ein Reproduzierbarkeitsproblem bleibt: Die zehn älteren Basis-Migrationen aus
der bereits vorhandenen Supabase-Historie sind im aktuellen Git-Stand nicht
enthalten. Auch die Waitlist-Tabellenmigration liegt lokal vor, ist aber nicht
als eigene Version in der Remote-Historie registriert. Die laufende
Produktionsdatenbank ist davon nicht betroffen; ein vollständiger Neuaufbau
einer leeren Supabase-Instanz ist damit noch nicht nachgewiesen. Vor einem
künftigen Neuaufbau muss das historische Basisschema aus Git-Historie oder
einem geprüften Schema-Dump wiederhergestellt werden. Es wurde kein neues
Supabase-Projekt angelegt.


Die vorhandene Datenstruktur wich von der aktuellen Anwendung ab. Deshalb
wurde zuerst eine additive Kompatibilitätsschicht ergänzt:
- bestehende Missionen behalten ihre IDs und Inhalte; Kontext und
  Autonomiestufen werden auf die aktuellen Felder abgebildet;
- bestehende Missionsschritte erhalten Eigentümer, Planversion und
  Schritt-Reihenfolge; die ältere `position`-Spalte bleibt kompatibel;
- Agenten und Profile erhalten die von der aktuellen Anwendung erwarteten
  Felder;
- ein Trigger befüllt die Legacy-Position bei neuen Schritten automatisch;
- doppelte RLS-Policies und ein redundanter Index wurden entfernt.

Nach den Änderungen blieben die produktiven Bestände erhalten:

| Tabelle | Datensätze |
| --- | ---: |
| missions | 7 |
| mission_steps | 29 |
| agents | 2 |
| profiles | 2 |
| waitlist | 3 |
| mission_events | 44 |
| mission_jobs | 10 |

Alle 36 öffentlichen Tabellen haben RLS aktiviert. Ein transaktionaler
Rollback-Smoke-Test für `ctrlon_save_plan` lief erfolgreich; die Testdaten
wurden zurückgerollt.

## 4. Produktive Anwendung und Prüfungen

- `https://www.ctrlon.app/api/status`: HTTP 200, Status `operational`,
  keine fehlenden Tabellen.
- `https://www.ctrlon.app/api/waitlist`: HTTP 200; aktueller Bestand 3.
- `www.ctrlon.app` ist der Produktionshost; `ctrlon.app` leitet dorthin um.
- Vercel-Produktionsdeployment ist dem Repository
  `ctrlon-app/ctrlon`, Branch `main`, zugeordnet.
- Lokale Sandbox-Prüfung auf dem aktuellen Code: 91/91 Tests bestanden,
  TypeScript fehlerfrei, Produktionsbuild erfolgreich.
- `npm audit`: nach Aktualisierung der Lockfile 0 bekannte Schwachstellen.
- ESLint: 0 Fehler, 0 Warnungen.
- Der Kontakt-Endpunkt liefert bei GET erwartungsgemäß 405. Ein erfolgreicher
  produktiver POST mit echter Speicherung und E-Mail-Versand wurde aus
  Vorsicht nicht ausgelöst.

## 5. Provider und Kosten

OpenRouter ist verbunden und stellt zwei Modelle bereit. APInex und Vercel AI
Gateway sind nicht verbunden. Es wurde kein kostenpflichtiger Modellaufruf
ausgelöst. Die Produktionsobergrenze bleibt `free_only`; Paid-Fallback ist
deaktiviert.

## 6. Noch offen vor einer uneingeschränkten Freigabe

1. Supabase-Einstellung „Leaked Password Protection“ aktivieren.
2. Datenschutztexte um Kontaktformular, Missionen/Memory, Provider,
   Audit/Nutzung sowie Aufbewahrung und Löschung ergänzen und rechtlich prüfen.
3. Kontaktformular mit freigegebenem Testempfänger vollständig testen,
   einschließlich Speicherung und optionalem Resend-Versand.
4. Authentifizierten Missionen-End-to-End-Test durchführen: anlegen,
   planen, bestätigen, ausführen, freigeben, evaluieren und exportieren.
5. Backups, Monitoring und Error-Tracking verbindlich konfigurieren.
6. Die drei ESLint-Warnungen bereinigen.

Die Anwendung meldet technisch `operational`. Das ist kein Ersatz für die
noch offenen fachlichen, rechtlichen und betrieblichen Abnahmen.
