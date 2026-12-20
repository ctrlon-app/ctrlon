# CTRLON – Produkt- und Plattformplan

Stand: 20. Dezember 2026  
Status: Konsolidierte Produktgrundlage für die nächste Entwicklungsphase  
Repository: https://github.com/ctrlon-app/ctrlon  
Produktdomain: https://www.ctrlon.app

## 1. Produktentscheidung

CTRLON wird als zentrale, modellunabhängige Steuerungs- und Ausführungsebene für digitale Arbeit entwickelt.

**Leitversprechen:** Der Nutzer definiert das Ziel. CTRLON versteht den Kontext, entwickelt einen Lösungsweg, orchestriert geeignete Modelle und Fähigkeiten, führt die Mission innerhalb festgelegter Grenzen aus und überprüft das Ergebnis.

CTRLON ist weder ein weiterer Chatbot noch ein einfacher Modellrouter. Der dauerhafte Wert liegt in der Verbindung von Mission Intelligence, Ausführungssteuerung, Sicherheitsregeln, Kontext und verifizierter Erfahrung.

Produktclaim: **Your World. One Intelligence.**  
Ergänzender Claim: **You define the goal. CTRLON finds the way.**

## 2. Zielgruppen und Markteintritt

### Primäre Startsegmente

1. Selbstständige und Wissensarbeiter, die regelmäßig KI für Recherche, Analyse und Dokumente einsetzen.
2. Kleine Unternehmen und Teams, die mehrere KI-Dienste nutzen, aber keine zentrale Steuerung haben.
3. Agenturen, IT-Dienstleister und Berater mit wiederkehrenden, mehrstufigen Arbeitsabläufen.

### Spätere Arbeitswelten

- Personal: persönliche Organisation und wiederkehrende Aufgaben.
- Business: Unternehmensprozesse, Vertrieb, Administration und Zusammenarbeit.
- Professional: spezialisierte Fach- und Wissensarbeit.
- Research: Recherche, Quellenprüfung, Analyse und Berichte.

Die Plattform ist langfristig breit. Der Markteintritt bleibt zunächst auf konkrete wissensbasierte Aufgaben fokussiert, die mit dem vorhandenen Mission Engine Stack zuverlässig erledigt werden können.

### Kernproblem

Nutzer müssen heute selbst Modelle, Anbieter, Agenten, Tools, Kosten, Datenschutz und Arbeitsschritte koordinieren. Ergebnisse liegen in getrennten Chats und Diensten. Ein Wechsel des Modells unterbricht häufig den Arbeitskontext. Die Qualität der Resultate ist schwer nachvollziehbar.

CTRLON übernimmt die Koordination und hält Mission, Kontext, Regeln und Ergebnisse in einem System.

## 3. Produktarchitektur

### 3.1 Mission Engine – zentraler Ablauf

1. Understand: Ziel, Kontext, Nutzerpräferenzen und Erfolgskriterien erfassen.
2. Strategize: Lösungsweg und abhängige Arbeitsschritte erstellen.
3. Orchestrate: geeignete Modelle und freigegebene Fähigkeiten bestimmen.
4. Execute: Arbeitsschritte begrenzt, nachvollziehbar und wiederaufnehmbar ausführen.
5. Verify: Ergebnisse, Quellen und Akzeptanzkriterien überprüfen.
6. Learn: freigegebene und verifizierte Erfahrungen strukturiert speichern.

Die Mission Engine bleibt Eigentümerin von Status, Checkpoints, Berechtigungen und Lernzustand. Ein Modell ist eine austauschbare Ressource und niemals Eigentümer des Missionszustands.

### 3.2 Produktmodule

| Modul | Aufgabe | Stand |
|---|---|---|
| Mission Studio | Missionen erstellen, planen, ausführen und Ergebnisse ansehen | Grundfunktion implementiert |
| Mission Intelligence | Zielverständnis, Plan und Erfolgskriterien | Planer implementiert; Sprach- und Aktualitätsregeln nachschärfen |
| Model Hub | Modellkatalog, Auswahl und Providerzugang | OpenRouter-Grundlage implementiert |
| Capability Registry | Fähigkeiten und Integrationen katalogisieren | Registry implementiert |
| Plugin Studio | Integrationen verwalten und Verbindungen vorbereiten | Vormerkung/Registry; keine allgemeine externe Aktionsausführung |
| Agent Registry | Rollen und spezialisierte Agenten verwalten | Grundfunktion vorhanden |
| Workflow Studio | Wiederverwendbare Workflow-Definitionen | Grundfunktion vorhanden; Ausführung/Trigger ausbauen |
| Action Control | Kosten, Datenschutz, Rechte und Freigaben | Policy-Grundlagen vorhanden; vollständiger Lebenszyklus offen |
| Mission Memory | Kontext, Präferenzen und erfolgreiche Abläufe | Teilweise vorbereitet |
| Verification Engine | Quellen- und Ergebniskontrolle | Erste Prüfpfade implementiert |
| Learning Engine | Aus verifizierten Ergebnissen lernen | Geplant |

### 3.3 Bedienebenen

- Simple Mode: Ziel beschreiben, Ergebnis erhalten.
- Control Mode: Plan, Fortschritt, Ressourcen und Kosten nachvollziehen.
- Expert Mode: Modelle, Provider, Skills, Integrationen und Regeln verwalten.

Der Simple Mode ist Standard. Technische Komplexität bleibt zugänglich, aber nicht im Weg.

## 4. Architekturprinzipien

### Unveränderliche Grundsätze

- Modellunabhängigkeit: Provider können ausgetauscht werden, ohne Missionen oder Daten zu verlieren.
- Free-first: kostenlose Modelle werden bevorzugt, sofern Eignung und Verfügbarkeit nachgewiesen sind.
- BYOK: Nutzer können eigene Provider-Zugänge hinterlegen.
- Keine stillen Kosten: kostenpflichtige Modellnutzung benötigt ausdrückliche Aktivierung und Freigabe.
- Durable Execution: Missionszustände und Checkpoints liegen in Supabase; Browser-Schließung darf eine eingereihte Mission nicht stoppen.
- Least Privilege: Jede Fähigkeit hat explizite Rechte, Risikostufe und Freigaberegel.
- Auditierbarkeit: Statuswechsel, Freigaben, Quellen und Ausführungsergebnisse sind nachvollziehbar.
- Sprachkonsistenz: Standardsprache Deutsch; Modelloutputs übernehmen die Sprache des Auftrags. Internationalisierung wird strukturiert ergänzt.
- Keine Capability-Vortäuschung: Eine Registry oder Vormerkung ist keine aktive Integration.
- Keine unbegrenzte Autonomie: externe, irreversible oder kostenpflichtige Aktionen benötigen passende Zustimmung.

### Technische Basis

| Bereich | Technologie | Rolle |
|---|---|---|
| Frontend | Next.js 16 / React 19 / TypeScript | Website und Workspace |
| Auth / Daten | Supabase Auth + PostgreSQL | Nutzer, Mandanten, Missionen, Events |
| KI-Zugang | OpenRouter | zentraler Modellzugang, Free-first |
| Recherche | Tavily | externe Webrecherche |
| Hosting | Vercel | Next.js und begrenzte Worker-Endpunkte |
| Orchestrierung | Cloudflare Workers / Workflows | dauerhafte Queue-Steuerung |
| Quellcode | GitHub | Versionierung und CI |
| Monitoring | Sentry / Vercel Observability | Fehler und Performance, Integration prüfen |
| Analytics | Mixpanel | Produktnutzung, datenschutzkonform konfigurieren |

### Datenhoheit und Sicherheit

- Supabase Row-Level Security auf nutzerbezogenen Daten.
- Service-Role-Schlüssel ausschließlich serverseitig.
- Provider-Secrets in dediziertem, verschlüsseltem Credential Vault, nicht in allgemeinen JSON-Konfigurationen.
- Serverseitige Berechtigungsprüfung vor jeder externen Aktion.
- Keine Secrets in Logs.
- Tenant- und Nutzerzuordnung in jeder Mission und Ausführung.
- Kostenlimits vor Modellaufrufen prüfen.
- Append-only Audit Events für sicherheitsrelevante Vorgänge.
- Freigaben als vertrauenswürdige serverseitige Datensätze, nicht als Client-Boolean.

## 5. Aktueller Implementierungsstand

Der vorhandene Stack und die bestehenden Funktionen bleiben die Grundlage. Es wird keine parallele Anwendung aufgebaut.

### Im Repository vorhanden

- Authentifizierter Workspace und Supabase-Anbindung.
- Missionserstellung, Planung und Mission Studio.
- Modellkatalog und verifizierte Free-Model-Auswahl über OpenRouter. Missionen nutzen ausschließlich kostenlose Textmodelle, prüfen strukturierte Ausgaben und wechseln bei Providerfehlern zu weiteren verifizierten Free-Endpunkten. Wenn kein Free-Endpunkt verfügbar ist, wird die Mission mit einem sichtbaren, manuell erneut ausführbaren Fehler beendet.
- Tavily-Rechercheadapter.
- Analyse- und Entwurfsschritte.
- Quellenprüfpfad und Abschlussberichtssynthese.
- Plugin-/Capability-Registry mit Risikometadaten.
- Agentenregister und Workflow-Definitionen.
- Durable Queue Tabellen und RPCs.
- Cloudflare Worker-Orchestrierung und geschützter Vercel-Ausführungspfad (Betriebsfähigkeit separat end-to-end nachweisen).

### Nicht als fertig vermarkten

- Universelle externe Aktionsausführung.
- Vollständige OAuth-Verbindungen für alle Katalog-Plugins.
- Beliebige MCP-Server-Ausführung.
- Vollständige Multi-Agenten-Kollaboration.
- Automatisches Lernen ohne explizite Qualitäts- und Freigaberegeln.
- Vollständige Team-/Mandantenadministration.
- Abrechnung, Credit Ledger und produktionsreife Tarife.
- Vollständig nachgewiesene autonome Mission-Ausführung in Production.

## 6. Website und Informationsarchitektur

Die öffentliche Website muss Produktverständnis und qualifizierte Early-Access-Anmeldungen erzeugen.

### Seitenstruktur

1. Startseite: klares Problem, Nutzenversprechen, Produktansicht, CTA.
2. Produkt: Mission Engine, Model Hub, Action Control, Mission Memory.
3. Plattform: Personal, Business, Professional, Research; Simple/Control/Expert Mode.
4. Sicherheit: Datenhoheit, Kostenregeln, Freigaben, Audit, Grenzen der Autonomie.
5. Preise: Free-first, BYOK, Abonnement, optionale CTRLON Credits, Team/Business; konkrete Beträge erst nach Kalkulation veröffentlichen.
6. Early Access: Waitlist, Segmentierung und qualifizierte Rückmeldung.
7. Rechtliches: Impressum und Datenschutz (bestehende Seiten erhalten).

### Messaging

- Nicht „noch eine KI“.
- Nicht „alle Agenten erledigen alles“.
- Stattdessen: eine zentrale Steuerung, die verschiedene KI-Ressourcen zu kontrollierten Ergebnissen organisiert.
- Nutzen konkret machen: weniger Wechsel zwischen Tools, nachvollziehbare Missionen, Kostenkontrolle, wiederverwendbarer Kontext.
- Live-Funktionen und geplante Funktionen sichtbar unterscheiden.

## 7. Geschäftsmodell

Das Grundprinzip lautet: CTRLON verkauft Organisation, Orchestrierung, Kontrolle, Kontext und Automatisierung. Es verkauft nicht dieselbe Modellinferenz doppelt.

### Einnahmequellen

1. Plattform-Abonnements.
2. CTRLON Credits für eigene Orchestrierungs-, Recherche-, Speicher- und Qualitätsleistungen.
3. Team-Lizenzen.
4. Business-Funktionen für Administration, Governance und Sicherheit.
5. Später: geprüfte Skills, Vorlagen und Integrationen im Marktplatz.

### Zugangsmodelle

- Free: begrenzter, tatsächlich nutzbarer Einstieg.
- BYOK: Nutzer tragen ihre eigenen Provider-Kosten.
- Managed Models: optionale, transparente Abrechnung über CTRLON, erst nach ausdrücklicher Aktivierung.

### Preislogik

Historische Konzeptwerte: Free 0 €, Starter 3,90 €/Monat, Plus 7,90 €/Monat, Team 5,90 €/Nutzer/Monat, Business individuell. Diese Werte sind nicht final und dürfen erst nach Kosten-, Support- und Zahlungsbereitschaftsprüfung als Tarife veröffentlicht werden.

### Was vor Preisfreigabe kalkuliert wird

- Kosten pro Mission nach Typ und Modell.
- Vercel-/Cloudflare-/Supabase-Infrastrukturkosten.
- Recherchekosten und externe API-Kontingente.
- Speicher- und Datenverkehrskosten.
- Supportaufwand und Rückerstattungsrisiko.
- Bruttomarge je Tarif und realistische Free-to-Paid-Konversion.

## 8. Priorisierter Umsetzungsplan

### Phase 0 – Produkt- und Betriebsstabilität

Abnahmekriterien:
- Mission wird genau einmal angelegt und genau einmal in die Queue aufgenommen.
- Planerstellung und Queue-Enqueue sind nicht von einem erfolgreichen Frontend-Reload abhängig.
- Job wird vom Worker übernommen; Lease, Checkpoint, Retry und Abschluss sind beobachtbar.
- Fehlerzustände werden verständlich in der UI angezeigt.
- Kein Status wird allein aus Frontend-Zustand abgeleitet.
- Deutsche Sprache durch alle Planungs-, Ausführungs- und Berichtsschritte.
- Aktuelle Zeitangaben werden dynamisch abgeleitet; kein statischer veralteter Zeitraum.
- Produktionsmission kann nach Browser-Schließen fortgesetzt werden.
- Tests decken Duplikate, Timeout, Worker-Ausfall, Retry und terminale Teilabschlüsse ab.
- Modellaufrufe sind zeitlich begrenzt; Missionssprache und aktuelles Datum werden vom ursprünglichen Auftrag bis in Recherche, Analyse und Bericht weitergegeben.

### Phase 1 – Ein überzeugender Kern-Use-Case

Eine vollständige Recherchemission:
1. Auftrag auf Deutsch eingeben.
2. Arbeitsplan mit Erfolgskriterien erstellen.
3. Mission automatisch in die dauerhafte Queue einreihen.
4. Aktuelle Quellen sammeln.
5. Aussagen und Quellen modellgestützt vorprüfen.
6. Analyse und Bericht erstellen.
7. Bericht mit Quellen, Chancen, Risiken und Einschränkungen speichern.
8. Nutzer kann Ergebnis ansehen, exportieren und Feedback geben.

### Phase 2 – Kontrollzentrum

- Free/BYOK/Managed-Modus.
- Kostenlimits und Nutzerpräferenzen.
- Provider-Verbindungen.
- Audit Log und Freigaben.
- Rollen und Berechtigungen.

### Phase 3 – Integrationen

- Credential Vault und OAuth.
- Eine sichere, read-only Referenzintegration end-to-end.
- Capability Grants und Freigaben.
- Weitere Connectoren schrittweise.
- REST/Webhooks, danach begrenztes MCP.

### Phase 4 – Mission Memory und wiederkehrende Arbeit

- Versionierte Nutzerpräferenzen.
- Verifizierte Arbeitsvorlagen.
- Wiederkehrende Missionen.
- Trigger und Scheduler.
- Feedback und Qualitätsmessung.

### Phase 5 – Teams und Monetarisierung

- Team-Workspaces, Rollen, gemeinsame Regeln.
- Abonnementverwaltung.
- Credit Ledger.
- Kosten- und Nutzungsberichte.
- Business Governance.

### Phase 6 – Capability Ecosystem

- Geprüfte Skills und Vorlagen.
- Bewertete Integrationen.
- Agenten-Komposition.
- Kontrollierte Erweiterung der verfügbaren Fähigkeiten.

## 9. Qualitäts- und Geschäftskennzahlen

### Produktqualität

- Mission Start Success Rate.
- Anteil Missionen mit mindestens einem erfolgreich gespeicherten Checkpoint.
- Completion Rate nach Missionstyp.
- Median Time to First Useful Result.
- Retry Rate und Anteil endgültiger Fehler.
- Anteil Ergebnisse mit erfüllten Erfolgskriterien.
- Quellenabdeckung und Anteil nicht verifizierbarer Aussagen.

### Wirtschaftlichkeit

- Kosten pro erfolgreicher Mission.
- Kosten pro aktivem Nutzer.
- Free-to-Paid Conversion.
- Retention nach 7/30 Tagen.
- Wiederholte Nutzung je Workspace.
- Bruttomarge je Tarif.
- Anteil Missionen, die ohne kostenpflichtige Modellinferenz erfolgreich abgeschlossen werden.

## 10. Definition of Done für CTRLON V1

CTRLON V1 gilt erst als abnahmefähig, wenn:

1. Ein Nutzer kann sich registrieren und einen sicheren Workspace nutzen.
2. Er kann eine Mission auf Deutsch beschreiben.
3. CTRLON erstellt einen aktuellen, deutschsprachigen Plan.
4. Die Mission wird dauerhaft und idempotent eingereiht.
5. Ein Worker übernimmt die Mission ohne offenen Browser.
6. Recherche, Analyse und Bericht werden schrittweise ausgeführt.
7. Zwischenergebnisse und Quellen werden gespeichert.
8. Fehler können wiederaufgenommen werden, ohne fertige Schritte zu duplizieren.
9. Das Ergebnis enthält Bericht, Quellen, Einschränkungen und Qualitätsprüfung.
10. Kostenpflichtige Modelle und externe Aktionen sind standardmäßig gesperrt.
11. Datenzugriffe sind serverseitig autorisiert und durch RLS abgesichert.
12. TypeScript, Lint, Tests und Production Build laufen erfolgreich.
13. Die Website beschreibt den tatsächlichen Funktionsstand ohne Übertreibung.
14. Ein externer Beta-Nutzer kann eine echte Aufgabe erledigen und das Ergebnis erneut aufrufen.

## 11. Arbeitsregeln für die Entwicklung

- Bestehende Architektur fortführen und zuerst prüfen, bevor neu gebaut wird.
- Jede größere Änderung in einem eigenen Branch und Pull Request.
- Keine Produktionsdeployments ohne Freigabe.
- Keine destruktiven Datenbankänderungen.
- Kein stiller Wechsel auf bezahlte Modelle.
- Keine Behauptung, dass ein Plugin oder Agent aktiv ist, solange Verbindung und Ausführung nicht getestet wurden.
- Jede Funktion erhält Tests für Erfolg, Fehler, leere Zustände und Berechtigungen.
- Technische Entscheidungen werden mit Begründung und Status dokumentiert.
- Jede Phase hat messbare Abnahmekriterien.

## 12. Nächste konkrete Arbeitspakete

1. Mission-Queue end-to-end stabilisieren und mit einem echten Production-Run nachweisen.
2. Sprache und Aktualität als globale Mission-Metadaten durch alle Modellaufrufe weitergeben.
3. Mission Studio reparieren: Planstatus, Queue-Status, Retry und Fehlermeldungen aus der Datenbank ableiten.
4. Öffentliche Produktwebsite als Conversion-Einstieg fertigstellen.
5. Produkt-/Feature-Inventar mit „Live“, „Im Ausbau“ und „Geplant“ im Workspace führen.
6. Erst danach weitere externe Integrationen und Monetarisierung produktiv schalten.

**Leitentscheidung:** Eine zuverlässige Mission, die ein echtes Problem löst, ist wertvoller als zehn unvollständige Agenten-Demos. Die langfristige Plattform bleibt breit; der erste kommerzielle Beweis ist ein verlässlicher digitaler Mitarbeiter für wiederkehrende Wissensarbeit.


## 13. Wettbewerbsbild und Positionierung

Recherche-Stichtag: 20. Dezember 2026. Die folgende Einordnung basiert auf öffentlich verfügbaren Produktdarstellungen der Anbieter. Anbieterbeschreibungen sind keine unabhängigen Leistungsnachweise.

| Anbieter | Sichtbarer Schwerpunkt | Konsequenz für CTRLON |
|---|---|---|
| Camunda | Enterprise-Prozessorchestrierung für Agenten, Menschen und Systeme; Governance, Tests, Audit und dauerhafte Ausführung | CTRLON sollte nicht versuchen, kurzfristig eine BPMN-Enterprise-Suite nachzubauen. Zuverlässige Ausführung und Kontrollen sind trotzdem Pflicht. |
| Moxo | Agentic Orchestration mit menschlichen Freigaben, Agenten verschiedener Plattformen, Kostenlimits und Audit | Freigaben, Zuständigkeiten und Audit sind bereits erwartete Produktmerkmale, keine alleinige Differenzierung. |
| Orq.ai | Entwicklerplattform mit Agent Runtime, Model Gateway, Evaluation, Observability und Modellwahl | CTRLON muss sich klar vom reinen Entwickler- und LLMOps-Produkt abgrenzen. |
| Decisions | Visueller Agenten- und Workflowbau mit Rules Engine, Approval und Decision History | Regeln und Protokollierung gehören in die Produktgrundlage. |
| Lindy / Relevance AI / Zapier Agents | Schneller Aufbau spezialisierter Assistenten und Automationen für konkrete Aufgaben | Der Einstieg muss einfacher und unmittelbar nützlich sein als ein komplexer Agentenbaukasten. |

Quellen:
- Camunda Agent Orchestration: https://camunda.com/orchestrate/agents/
- Moxo Agentic Orchestration: https://www.moxo.com/agentic-orchestration
- Orq.ai AI Gateway und Agent Runtime: https://orq.ai/solutions/saas
- Decisions AI Agent Platform: https://decisions.com/featured-ai
- Lindy Marktüberblick: https://www.lindy.ai/blog/best-ai-agents

### Positionierungsentscheidung

CTRLON tritt nicht als Enterprise-Prozessengine und nicht als No-Code-Agenten-Baukasten an.

Der Einstieg ist ein **persönlicher KI-Arbeitsraum für Menschen, Selbstständige und kleine Teams**:

- Ein Ziel statt vieler einzelner Chats.
- Ein fortbestehender Missionskontext statt isolierter Prompt-Verläufe.
- Modellwahl nach Aufgabe, Verfügbarkeit, Qualität und Kosten.
- Free-first und BYOK als glaubwürdiger Kostenvorteil.
- Sichtbarer Fortschritt und wiederverwendbare Ergebnisse.
- Kontrollierte Autonomie statt unbeschränkter Agentenrechte.

Die langfristige Vision bleibt eine zentrale Plattform für Personal, Business, Professional und Research. Der Markteintritt sollte mit drei Aufgaben beginnen, die häufig vorkommen und deren Ergebnis der Nutzer unmittelbar bewerten kann:

1. Recherche- und Marktbrief mit Quellen.
2. Dokumenten- und Informationsanalyse.
3. Wiederkehrende Berichte und strukturierte Entwürfe.

### Wettbewerbsvorteil, den CTRLON erst beweisen muss

Ein tragfähiger Vorteil entsteht nicht durch die Anzahl gelisteter Modelle oder Plugins. Er entsteht, wenn CTRLON wiederholt bessere Gesamtergebnisse liefert, weil es Kontext, Regeln, Quellen, Arbeitsstand und Qualitätsfeedback zusammenführt.

Dafür sind folgende Produktkennzahlen wichtiger als die Anzahl der Agenten:

- Anteil erfolgreich abgeschlossener Missionen.
- Zeit bis zum ersten brauchbaren Ergebnis.
- Anteil der Missionen, die ohne manuelle Wiederherstellung fortgesetzt werden.
- Kosten pro erfolgreich abgeschlossener Mission.
- Wiederverwendungsrate gespeicherter Arbeitsweisen.
- Anteil der Nutzer, die innerhalb von 7 und 30 Tagen zurückkehren.

### Konsequenz für die Roadmap

Die nächsten Investitionen gehen in Zuverlässigkeit, Mission Memory, nachvollziehbare Modellwahl und einen einzigen sicheren End-to-End-Connector. Ein Marktplatz, eine breite Plugin-Liste oder komplexe Agentenschwärme werden erst dann priorisiert, wenn wiederholte Nutzung und Zahlungsbereitschaft des Kernprodukts nachgewiesen sind.
