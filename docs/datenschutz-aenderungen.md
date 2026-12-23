# Vorgeschlagene Änderungen an der Datenschutzerklärung

Stand: 2026-12-23. **Die bestehenden Rechtstexte (`/impressum`,
`/datenschutz`) wurden nicht verändert.** Dieses Dokument sammelt konkrete
Ergänzungsvorschläge zur Prüfung und Freigabe durch die Verantwortlichen; es
ist keine Rechtsberatung.

## 1. Kontaktformular (`/kontakt`, `POST /api/contact`)

Vorschlag für einen Abschnitt „Kontaktformular“:

- Verarbeitete Daten: Name, E-Mail-Adresse, Betreff, Nachrichtentext, optional
  gewählter Anlass; technisch zusätzlich Zeitpunkt, IP-Adresse (nur für
  Missbrauchsabwehr/Rate-Limiting in `rate_limit_buckets`).
- Zweck: Bearbeitung der Anfrage, Kommunikation, Missbrauchsabwehr.
- Rechtsgrundlage: Art. 6 Abs. 1 lit. b bzw. f DSGVO.
- Speicherung: in `public.contact_messages` (nur serverseitig über
  `service_role` erreichbar).
- Versand eines Hinweises per E-Mail nur, wenn ein Versanddienstleister
  (Resend) konfiguriert ist.
- Löschung: nach abschließender Bearbeitung bzw. auf Anfrage.

## 2. Warteliste (`/`, `POST /api/waitlist`)

Ergänzen:

- Verarbeitete Daten: E-Mail-Adresse, optional Name/Unternehmen, Zeitpunkt,
  IP-Adresse (Rate-Limiting).
- Zweck: Information über den Start und Zugang – nur mit Einwilligung
  (Art. 6 Abs. 1 lit. a DSGVO), Widerruf jederzeit möglich.
- Speicherung in `public.waitlist`; Bestätigungs-/Benachrichtigungsmails nur
  bei konfiguriertem Versanddienst.

## 3. Missionen, Schritte, Freigaben und Audit

Ergänzen:

- Bei Nutzung des angemeldeten Bereichs werden Ziele, Aufgabenbeschreibungen,
  generierte Pläne, Schritteingaben und -ergebnisse, Freigabeentscheidungen,
  Fehlerinformationen, Bewertungen und Audit-Ereignisse gespeichert
  (`missions`, `mission_steps`, `approvals`, `mission_evaluations`,
  `audit_events`).
- Zweck: Vertragserfüllung und Nachvollziehbarkeit (Art. 6 Abs. 1 lit. b
  DSGVO); Audit-Ereignisse zusätzlich zur Sicherheit und Missbrauchsabwehr
  (Art. 6 Abs. 1 lit. f DSGVO).
- Freigaben und kritische Aktionen werden dokumentiert; Nutzer können
  Missionen exportieren (`GET /api/missions/[id]/export`) und Feedback
  speichern.

## 4. Mission Memory, Wissen und Vorlagen

Ergänzen:

- Gespeicherte Wissenseinträge (`knowledge_items`), aus Missionen abgeleitetes
  Memory (`mission_memory`) und Vorlagen (`mission_templates`) werden dem
  jeweiligen Konto zugeordnet gespeichert.
- Zweck: Bereitstellung der Funktion (Art. 6 Abs. 1 lit. b DSGVO); der Nutzer
  kann Einträge bearbeiten, deaktivieren oder löschen.
- Dateiimport erfolgt im Browser; gespeichert wird erst nach ausdrücklicher
  Bestätigung im Formular.

## 5. KI-Provider und Modellaufrufe

Ergänzen:

- Bei Modellaufrufen werden Eingaben (Prompt-Kontext) und Ausgaben an den
  gewählten Provider übermittelt. Lokal sind keine Provider-Schlüssel
  hinterlegt; kostenpflichtige Aufrufe/Fallbacks sind serverseitig gesperrt.
- Wenn der Nutzer eigene Provider-Zugänge (BYOK) hinterlegt, werden
  Zugangsdaten in `provider_connections` gespeichert; API-Schlüssel werden in
  der Oberfläche nicht im Klartext angezeigt und aus dem Kontoexport
  ausgeschlossen.
- Bitte ergänzen: Liste der tatsächlich eingesetzten Provider,
  Verarbeitungsregionen, Auftragsverarbeitungsverträge und Aufbewahrung beim
  Provider.

## 6. Nutzungs-, Kosten- und Auditdaten

Ergänzen:

- `usage_costs` speichert Provider, Modell, Token-Zahlen, geschätzte/erfasste
  Kosten, Latenz, Status und Fehlercode je Aufruf.
- `run_logs`/`mission_runs` speichern Ausführungsereignisse (Level, Ereignistyp,
  Meldung, Metadaten) zur Fehleranalyse und Nachvollziehbarkeit.
- `rate_limit_buckets` speichert gehashte/kombinierte Bucket-Schlüssel mit
  Ablaufzeit zur Missbrauchsabwehr.
- `notifications` speichert In-App-Hinweise zu Freigaben und Missionen.
- `organizations`/`organization_members` speichern Organisationen und
  Mitgliedschaften, sofern genutzt.
- Zweck: Vertragserfüllung, Sicherheit, Kostenkontrolle; Aufbewahrung nach
  gesetzlichen Pflichten bzw. bis zur Kontolöschung.

## 7. Aufbewahrung, Export und Löschung

Ergänzen:

- Export: `GET /api/account/export` liefert die gespeicherten Kontodaten als
  JSON-Download (ohne Provider-Geheimnisse).
- Löschung: `POST /api/account/delete` löscht nach Bestätigung mit `"DELETE"`
  das Auth-Konto; fachliche Tabellen werden per `on delete cascade` entfernt.
- Empfehlung: konkrete Aufbewahrungsfristen für `contact_messages`,
  `waitlist`, `audit_events`, `run_logs` und `rate_limit_buckets` festlegen und
  im Text nennen; Löschung von Kontaktdaten nach Bearbeitung.
- Bitte prüfen: Fristen für Backups und deren Löschung sowie ein
  Verzeichnis der Verarbeitungstätigkeiten.

## 8. Learning Engine (Outcome Ledger, Learning Memory, Experimente)

Ergänzen:

- Die Learning Engine speichert zur Verbesserung von Missionsplänen reale
  Missions-Outcomes (`learning_outcomes`) mit Aufgabenklasse, Komplexität,
  Intent, Strategie-Signatur, Variante, gekürztem und gehashtem Ziel
  (`goal_excerpt`, `goal_hash`), Qualitäts-/Erfolgswerten, gemessenen
  Dimensionen, Kosten, Dauer, Retry-/Nacharbeitszahlen, Modell-/Agenten-/
  Werkzeug-Slugs, Freigabezusammenfassung und redigierten Korrekturhinweisen.
- Daraus abgeleitete Erkenntnisse (`learning_insights`) enthalten Herkunft,
  Evidenzniveau, Datenherkunft (real oder synthetisch), Vertrauensstufe,
  Version, Gültigkeits-/Prüfdatum, Themenbezug und ggf. Widerspruchsmarkierung.
- `learning_strategies` speichert die strukturelle Strategie-Signatur;
  `learning_candidates` speichert Strategie-Kandidaten, Evidenz, Freigabe- und
  Rollback-Provenienz; `learning_experiments` speichert synthetische
  Benchmark-Ergebnisse (keine realen Nutzerinhalte).
- Es findet keine automatische Übertragung von Lerndaten zwischen Konten statt
  (`scope = 'user'`, `user_id`-Filter und RLS). Schreiben erfolgt nur
  serverseitig; `authenticated` kann ausschließlich die eigenen Zeilen lesen.
- Vor Speicherung werden Secrets und sensible Schlüssel redigiert; Ziele werden
  nur gekürzt und gehasht abgelegt. Synthetische Benchmark-Ergebnisse werden
  nicht in produktive Kennzahlen eingerechnet.
- Zweck: Bereitstellung der Lernfunktion und Nachvollziehbarkeit von
  Planänderungen (Art. 6 Abs. 1 lit. b DSGVO), Sicherheit/Integrität der
  Regelanwendung (Art. 6 Abs. 1 lit. f DSGVO).
- Aufbewahrung: bis zur Kontolöschung bzw. Missionslöschung (Cascade);
  Erkenntnisse tragen zusätzlich empfohlene Prüf-/Ablaufdaten. Der Kontoexport
  (`GET /api/account/export`) enthält alle Learning-Daten des Kontos.
- Bitte ergänzen: konkrete Aufbewahrungsfristen für `learning_outcomes` und
  `learning_insights` sowie ob eine manuelle Löschung einzelner
  Lerndatensätze zusätzlich zur Kontolöschung angeboten werden soll.

## 9. Noch zu entscheiden

- Name und Anschrift des Verantwortlichen (aus Impressum übernehmen).
- Datenschutzbeauftragter/Kontaktweg für Betroffenenrechte.
- Hosting-/Auftragsverarbeiterliste (Supabase, Hosting, Resend, Provider).
- Ob IP-Adressen in Logs gekürzt werden sollen, bevor produktiv geloggt wird.
