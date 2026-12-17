# CTRLON – Pre-release Readiness
Stand: 17.12.2026
Branch: main
Repository: https://github.com/ctrlon-app/ctrlon

## Produktziel für die Pre-Version
CTRLON ist eine zielorientierte, anbieterunabhängige Steuerungs- und Ausführungsebene. Die Pre-Version muss einen Nutzerauftrag annehmen, planen, mit vorhandenen Fähigkeiten bearbeiten, Ergebnisse dauerhaft speichern und Einschränkungen offen ausweisen.

## Nachgewiesene Funktion
### Durable Mission Execution
- Supabase bleibt Quelle des Missionszustands und der Nutzerrechte.
- Cloudflare Workflows übernehmen langlebige Hintergrundausführung.
- Cloudflare Worker `ctrlon-mission-orchestrator` ist mit 100 % Traffic aktiv.
- Runtime-Bindings: `CTRLON_WORKER_SECRET`, `CTRLON_WORKER_URL`, `MISSION_QUEUE`.
- Recovery-Cron: `*/5 * * * *`.
- Mindestwartezeit zwischen Worker-Aufrufen: 5 Sekunden, damit sie zu `acknowledge_mission_job` passt.
- Browserunabhängigkeit wurde mit Mission `Test_ALPHA_2` nachgewiesen: Workflow lief mehrstufig und schloss sich erfolgreich ohne Browser-Interaktion ab.
- Die Mission speicherte sechs von sechs Arbeitsschritten, einen Bericht mit 27 Quell-URLs und etwa 28.753 Zeichen. Der Bericht ist allerdings ein transparentes Quellen-Dossier, keine KI-synthetisierte Bewertung. Grund: kein bestätigtes kostenloses Chatmodell über den damaligen Resolver. Keine unabhängige Faktenprüfung.

### Website Builder
- Statische HTML-Generierung, Schema-Validierung und Rendering liegen im Repository.
- Mission Studio zeigt die Website-Vorschau in einem Sandbox-Iframe und bietet die Speicherung des Ergebnisses.
- Fallback auf deterministische, responsive Vorlage ist in `src/app/api/missions/[id]/build/route.ts` implementiert; wird als `template_fallback` gekennzeichnet.
- KI-generierte Website-Struktur nutzt den gemeinsamen kostenlosen Modellresolver, sobald ein Modell verfügbar ist.
- Die neue Fallback-Route ist noch nicht live getestet, da Vercel-Deployments blockiert sind.

## Code-Stand im aktuellen main
- `src/lib/ai/openrouter.ts`: gezielte OpenRouter-Modellabfrage mit q, Text-Modality- und Chat-Completions-Filtern; Nullpreis für Prompt und Completion wird geprüft.
- `src/app/api/missions/[id]/build/route.ts`: deterministischer Website-Fallback.
- `src/app/api/internal/mission-worker/route.ts`: bestätigt Job-Status vor Ack und gibt den gespeicherten Retry-Zeitpunkt aus.
- `cloudflare/mission-scheduler/src/index.ts`: mehrstufige Workflow-Verarbeitung mit persistenter Wiederaufnahme.
- `src/components/MissionConsole.tsx`: queued/running wird getrennt angezeigt; Warteschlange zeigt Versuchszeit und letzten Fehler.
- Floating glow animation in Mission Studio bleibt aktiv; Kartenabstände bleiben vergrößert.

## Free ecosystem assessment
- `ripienaar/free-for-dev`: kuratierte Liste kostenloser Entwicklerdienste; kein Runtime-Framework.
- `nejib1/Free-LLM`: lokaler Free-model router; mögliches späteres Local Gateway, aber kein gehosteter Worker-Ersatz, wenn das Endgerät offline ist.
- `walidboulanouar/freefall`: lokale Desktop-/MCP-/Agentensteuerung; möglicher späterer Local Companion, keine direkte Server-Runtime für CTRLON.
- Cloudflare Skills sind auf dem Nutzerrechner installiert. Sie sind Entwicklungswerkzeuge, keine produktiven Runtime-Abhängigkeiten.
- Diese Projekte sind nicht in die Mission Engine eingebaut worden, weil sie das heutige Serverziel nicht direkt erfüllen.

## Release-Blocker
- Vercel hat den kostenlosen API-Deployment-Tagesgrenzwert überschritten: `api-deployments-free-per-day` (HTTP 402, retry after 86400 s).
- Aktive Production bleibt auf Commit `14e607bd522292aa7bad5c17120cf355cc57f7ed`, Deployment `dpl_B6VqwnHiYPRx1TPnPkxoTAWwee7R`, READY.
- Neuere Änderungen auf `main` sind gespeichert, aber noch nicht auf Production. Keine Vercel-Planänderung oder Umgehung wurde ausgelöst.

## Nächste Schritte nach Wiederöffnung des Vercel-Deploymentkontingents
1. Einen einzigen Production-Build des aktuellen main auslösen.
2. Build- und TypeScript-Ergebnisse prüfen.
3. In Mission Studio eine neue Testmission starten.
4. Eine neue Website aus einer konkreten Zielbeschreibung generieren; Template-Fallback muss HTML, Preview und Download liefern.
5. Mit dem Research Agent prüfen, ob der gezielte OpenRouter-Resolver ein kostenloses Chatmodell findet. Falls ja: echte strukturierte Synthese testen. Falls nein: transparenten Quellen-Dossier-Fallback beibehalten.
6. Browser schließen und den vollständigen Ablauf anhand von Supabase-Missionsstatus, Job, Schritten, Bericht und Cloudflare Workflow belegen.

## Abnahmekriterien
- Kein Erfolg nur aufgrund eines HTTP-200 oder einer Workflow-Instanz.
- Mission nur dann als abgeschlossen, wenn Ergebnis dauerhaft gespeichert wurde.
- Deterministischer Fallback muss als solcher markiert werden.
- Keine automatische kostenpflichtige Modellroute.
- Keine neue Infrastruktur nur um ihrer selbst willen.
