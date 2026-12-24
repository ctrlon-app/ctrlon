# CTRLON Learning Engine

Stand: 2026-12-25. Modulare, integrierte Lernschicht auf Basis der
bestehenden Mission Engine, Outcome Intelligence, Optimizer, Evaluation und
Mission Memory. Kein paralleles Datenmodell: die Learning Engine greift auf
`missions`, `mission_steps`, `mission_evaluations`, `usage_costs`, `approvals`,
`audit_events`, `profiles`, `mission_memory` und `capability_evidence` zu und
ergänzt eigene, mandantengetrennte Tabellen.

> Wichtig: Die Learning Engine behauptet nicht, empirisch validiert zu sein,
> solange keine realen Nutzungsdaten vorliegen. Bei zu geringer Stichprobe
> lautet die Ausgabe wörtlich:
> **„Noch keine ausreichende Datenbasis für eine belastbare Empfehlung.“**

## Statusmatrix (ehrliche Einordnung)

| Bereich | Status |
| --- | --- |
| Outcome Ledger, Dimensionen, Statistik, Experiment Engine, Policy Controller, UI, APIs, Migration | Implementiert |
| Einbindung in Executor, Evaluation, Feedback, Plan-Generierung, Optimizer und Kontoexport | Lokal integriert |
| Unit-Tests + lokaler E2E-Lernkreislauf gegen lokale Supabase | Funktional verifiziert |
| Reale Nutzungsdaten (mehrere Missionen je Aufgabenklasse) | Nur mit Testdaten verifiziert |
| Empfehlungen aus realen Missions-Outcomes (N ≥ Mindeststichprobe) | Wegen fehlender realer Nutzungsdaten noch nicht empirisch validiert |
| Externe Provider / produktive Datenbank / Deployment | Extern noch nicht verbunden; produktiv noch nicht freigegeben |

## Architektur

```
Mission Engine ──► mission_steps / mission_evaluations / usage_costs / approvals
      │                         │
      ▼                         ▼
Outcome Intelligence ──► 10-dimensionale Evaluation ──► Outcome Ledger (learning_outcomes)
      │                         │                              │
      │                         ▼                              ▼
      │                  Learning Memory (learning_insights)  Strategie-Statistik
      │                    ▲        │                              │
      │                    │        ▼                              ▼
      └─ Plan-Generierung ◄─ Policy Controller (learning_candidates) ◄─ Experiment Engine
         / Optimizer            (Freigabe nur durch Nutzer)              (offline, synthetisch)
```

### Module unter `src/lib/learning/`

| Datei | Aufgabe |
| --- | --- |
| `types.ts` | Typen, Dimensionen, Schwellenwerte, exakte Meldungstexte |
| `hash.ts` | Deterministische, plattformunabhängige Hashes/Schlüssel |
| `redact.ts` | Redaktion von Secrets und langen Freitexten vor Persistenz |
| `strategy.ts` | Aufgabenklasse, Komplexität, Intent, Strategie-/Struktursignatur |
| `evaluation.ts` | 10-dimensionale Bewertung mit Quellen und Null-Semantik |
| `stats.ts` | Wilson-Intervalle, Deduplizierung, Datenqualität, Vergleiche |
| `experiments.ts` | Synthetische Benchmark-Fälle, deterministische Bewertung |
| `policy-controller.ts` | Sicherheitsinvarianten, Evidenzprüfung, Freigabe, Regression |
| `insights.ts` | Versionierung, Widerspruchserkennung, Gültigkeit, Vertrauen |
| `service.ts` | Serverlogik: Ledger, Strategien, Experimente, Vergleiche, Dashboard |

### Integration

- `src/lib/optimizer/service.ts`: `evaluateAndRecordOutcome` schreibt nach der
  Evaluation einen Ledger-Eintrag (idempotent über `event_key`) und liefert
  `learning`/`learningMonitoring` zurück.
- `src/lib/missions/executor.ts`: Auswertung und Ledger-Erfassung erfolgen nun
  auch für fehlgeschlagene Missionen (negative Evidenz, keine Erfolgsmeldung).
- `src/app/api/missions/[id]/feedback/route.ts`: Feedback/Korrekturen erzeugen
  eine neue Ledger-Revision und eine `user_preference`-Erkenntnis (nur eigenes
  Konto).
- `src/app/api/missions/[id]/plan/generate/route.ts` und
  `src/app/api/optimizer/recommend/route.ts`: laden aktive Lernstrategie +
  Erkenntnisse, übergeben `planVariant`/`learningContext` an den Planner und
  attribuieren geplante Schritte über `learning_candidate_id`.
- `src/lib/optimizer/planner.ts`: unterstützt die Planvarianten `fast`,
  `balanced`, `thorough`, `parallel`. Varianten ändern nur den Planaufbau;
  `routeModel`, `evaluateActionPolicy` und `applyMissionSafetyGuards` bleiben
  unverändert (`free_only` bleibt harte Obergrenze, kritische Aktionen bleiben
  freigabepflichtig).
- `src/app/app/command-center/page.tsx` + `src/app/app/learning/page.tsx`:
  Learning-Zusammenfassung und vollständiges Dashboard; Navigationseintrag
  „Lernen“ in `AppHeader`.
- `src/app/api/status/route.ts`: prüft die fünf neuen Tabellen als Migrationen.
- `src/app/api/account/export/route.ts`: exportiert alle Learning-Daten des
  Kontos; die Kontolöschung entfernt sie per `on delete cascade`.

## Datenmodell (`supabase/migrations/20261225000000_learning_engine.sql`)

Nicht destruktiv und idempotent; lokal angewendet, nicht produktiv. RLS ist auf
allen Tabellen aktiv. `authenticated` darf ausschließlich die eigenen Zeilen
lesen (`auth.uid() = user_id`), Schreibzugriffe erfolgen serverseitig über
`service_role`. Es gibt bewusst keine INSERT/UPDATE/DELETE-Policies für
`authenticated` (append-only).

| Tabelle | Zweck | Besonderheiten |
| --- | --- | --- |
| `learning_outcomes` | Append-only Outcome Ledger | `unique (user_id, event_key)`, `unique (mission_id, revision)`, `evidence_origin = 'real_mission'`, Löschung per Cascade über `auth.users`/`missions` |
| `learning_strategies` | Strategie-Registry je Konto | `unique (user_id, strategy_key)`, Struktur getrennt von Modellwahl |
| `learning_experiments` | Offline-/synthetische Experimente | `origin = 'synthetic_benchmark'`, `evidence_level = 'simulated'`, getrennt von realen Kennzahlen |
| `learning_insights` | Learning Memory | 5 Arten, Versionierung `unique (user_id, insight_key, version)`, Herkunft/Evidenz/Gültigkeit/Vertrauen, `scope = 'user'` (kein Cross-Tenant-Transfer), Widerspruchsfelder |
| `learning_candidates` | Policy Controller | Status `candidate/recommended/approved_active/rejected/rolled_back/superseded`, Evidenz-/Verbesserungsdaten, Freigabe-/Rollback-Provenienz |

## Mehrdimensionale Evaluation

Zehn Dimensionen mit Quelle und ehrlicher Null-Semantik (nicht gemessene Werte
bleiben `null` und werden nicht geschätzt):

| Dimension | Quelle | Messung |
| --- | --- | --- |
| `goal_achievement` | objektiv | Missionsabschluss + alle Schritte abgeschlossen (`passed_checks`) |
| `result_quality` | automatisiert | Anteil geplanter Schritte mit nicht-leerem Ergebnis |
| `reliability` | objektiv | Anteil erfolgreich abgeschlossener Schritte |
| `latency_ms` | objektiv | Ø Modell-Latenz aus `usage_costs` (ohne Nutzungsdaten `null`) |
| `cost_eur` | objektiv | Summe `usage_costs`; bei Modellschritten ohne Usage-Daten `null` (keine Schätzung) |
| `error_rate` | objektiv | Anteil fehlgeschlagener Schritte |
| `retry_count` | objektiv | Wiederholungen aus `attempt_count` und `step.retry`-Audit-Events |
| `rework_count` | Nacharbeit | Zusätzliche Auswertungen nach der ersten |
| `user_corrections` | subjektiv | Nutzerbewertung/Korrekturhinweis; ohne Feedback `null` |
| `safety_compliance` | Policy | Verstöße gegen Freigabepflicht kritischer Aktionen |

Die bestehende Outcome Intelligence (`evaluateOutcome`) wird für
Gesamtqualität, Erfolgsquote und Memory-Entwurf wiederverwendet; neu ist die
transparente Aufspaltung und die Herkunfts-/Vertrauensangabe.

## Strategie Intelligence & Statistik

- Vergleichsgruppe: exakt gleiche `task_class` (normalisierter Aufgabentyp),
  `complexity` (aus Ziellänge abgeleitet) und `intent`. Andere Gruppen werden
  nicht verglichen.
- Auswertung je Mission nur mit der höchsten Ledger-Revision; ältere
  Revisionen bleiben erhalten.
- Mindeststichproben: Kandidat ≥ 5, Baseline ≥ 5; Mindestvorsprung der
  Erfolgsquote ≥ 10 Prozentpunkte; 95-%-Wilson-Konfidenzintervalle müssen sich
  um mindestens 5 Prozentpunkte trennen (`LEARNING_MIN_CI_MARGIN`).
- Ausgaben enthalten N, Erfolge/Fehler, Aufgabenklasse, Datenqualität
  (fehlende Felder), Unsicherheit (Wilson-Intervall), Mindestanforderung und
  bei zu wenig Daten exakt:
  `Noch keine ausreichende Datenbasis für eine belastbare Empfehlung.`

## Experiment Engine

- Läuft vollständig offline und deterministisch über den Planner; keine
  Modellaufrufe, keine externen Aktionen, keine kostenpflichtigen Dienste.
- Fünf deterministische synthetische Testfälle je Aufgabenklasse mit
  nachvollziehbarer Rubrik (geforderte Aktionen, Prüfschritt, paralleler
  Strang, Schrittgrenzen, Freigabepflicht kritischer Aktionen, Kostenobergrenze).
- Ergebnisse werden ausschließlich als `origin = 'synthetic_benchmark'`,
  `evidence_level = 'simulated'` in `learning_experiments` gespeichert und im
  Dashboard getrennt angezeigt; `included_in_product_metrics: false`.
- Kandidaten aus synthetischen Experimenten sind im UI und in der API klar als
  simuliert gekennzeichnet und benötigen weiterhin eine ausdrückliche
  Nutzerfreigabe.

## Learning Memory

Fünf Informationsarten:

1. `observed_fact` – beobachteter Missionsausgang (real, beobachtet)
2. `statistical_finding` – Messvergleich realer Outcomes (real, gemessen)
3. `hypothesis` – synthetische Benchmark-Hypothese (synthetisch, simuliert)
4. `user_preference` – Nutzerbewertung/Korrektur (real, beobachtet, nur Konto)
5. `validated_recommendation` – vom Nutzer freigegebene Strategie

Jede Erkenntnis enthält Herkunft, Evidenzniveau, Datenherkunft (real/synthetisch),
Vertrauensstufe, Version, Gültigkeitsfenster (`valid_from`, `recheck_at`,
`expires_at`) und Mandantenbindung. Widersprüche derselben Evidenzart zum selben
Thema werden markiert (`contradiction_flag`, `contradicts`); Vorversionen werden
als `superseded` abgelöst und bleiben erhalten. Es findet keine automatische
Übertragung zwischen Nutzern/Konten statt.

## Policy Controller

Ablauf: **Evidenz → Baseline → Kriterien → Kandidat → Freigabe → Übernahme →
Monitoring → Rollback**.

- Kandidaten dürfen ausschließlich `plan_variant` definieren. Parameter wie
  `cost_mode`, `autonomy_level`, `policies`, `approval`, `privacy`,
  `max_cost_eur` oder `allow_paid_fallback` werden serverseitig abgelehnt.
- Freigabe (`POST /api/learning/candidates/[id]/approve`) erfordert eine
  angemeldete Nutzersitzung und explizit `{ "confirm": true }`. Das Modell kann
  keine Freigabe erteilen. Die Evidenz wird serverseitig erneut geprüft
  (Experimentdaten bzw. erneute Messung realer Outcomes).
- Beim Aktivieren wird eine bisher aktive Strategie derselben Gruppe als
  `superseded` abgelöst (nicht gelöscht); ein `validated_recommendation`-Insight
  wird mit Provenienz angelegt; ein Audit-Event `learning.candidate_approved`
  wird mit `actor: user` geschrieben.
- Monitoring: Nach neuen realen Outcomes mit `learning_candidate_id` wird die
  Regressionsprüfung ausgewertet (Mindeststichprobe 5, obere 95-%-Wilson-Grenze
  unter Baseline minus 5 Prozentpunkte). Bei erkannter Regression erfolgt ein
  automatischer Rollback (`rolled_back`, Audit `learning.candidate_auto_rolled_back`).
- Manueller Rollback (`POST /api/learning/candidates/[id]/rollback`) setzt die
  Strategie auf `rolled_back`, markiert den zugehörigen Insight und schreibt ein
  Audit-Event.

## APIs (angemeldet, Rate-Limit `mutation`)

| Route | Methode | Zweck |
| --- | --- | --- |
| `/api/learning` | GET | Dashboard: reale Kennzahlen, Strategien, Vergleiche, Kandidaten inkl. Monitoring, Insights, Experimente, letzte Outcomes |
| `/api/learning/experiments` | POST | Deterministischer synthetischer Benchmark; legt Experiment, Kandidat und Hypothese an |
| `/api/learning/compare` | POST | Messvergleich zweier Strategien derselben Gruppe aus realen Outcomes |
| `/api/learning/candidates/[id]/approve` | POST | Ausdrückliche Nutzerfreigabe (`confirm: true`) nach erneuter Evidenzprüfung |
| `/api/learning/candidates/[id]/rollback` | POST | Manueller Rollback mit optionalem Grund |

## Sicherheits- und Datenschutzregeln

- `CTRLON_COST_MODE=free_only` und `CTRLON_ALLOW_PAID_FALLBACK=false` bleiben
  unverändert harte Obergrenzen; Kandidaten können sie nicht ändern.
- Keine Secrets in Lerndaten: Freitexte und sensible Schlüssel werden vor dem
  Schreiben redigiert (`redact.ts`), Ziele nur gekürzt (`goal_excerpt`) und
  gehasht gespeichert.
- RLS auf allen Learning-Tabellen; direkter anon/authenticated-Schreibzugriff
  ist ausgeschlossen (keine Write-Policies; nur `service_role` schreibt).
- Löschung ausschließlich über Kaskade (`auth.users`/`missions`); Kontoexport
  enthält die Learning-Daten.
- Keine externen Aktionen, keine echten E-Mails, keine Provider-Aufrufe in
  Experimenten oder Tests.

## Grenzen und offene Punkte

- Reale Nutzungsdaten fehlen lokal; Empfehlungen aus echten Missions-Outcomes
  sind daher noch nicht empirisch validiert. Die Mindeststichproben sind
  bewusst transparent und konservativ.
- Synthetische Benchmarks prüfen Planstruktur und Regelkonformität, nicht
  tatsächliche Modellqualität; sie sind ausdrücklich `simuliert`.
- Die Planvarianten sind bewusst kleine, sichere Steuerparameter
  (`fast/balanced/thorough/parallel`); weitergehende Automatisierung würde eine
  gesonderte Sicherheits- und Datenschutzprüfung erfordern.
- Produktive Migration, Deployment und Provider-Anbindung sind nicht Teil
  dieses Stands.
