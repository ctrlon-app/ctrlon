---
description: Unabhängiger Code- und Security-Review mit dem Reviewer-Subagent
agent: build
---

Reviewe den folgenden Scope für CTRLON.APP: $ARGUMENTS

Vorgehen:
1. Starte den Subagent `reviewer` mit dem vollständigen Scope (z. B. Commit, Branch-Diff, Dateipfade oder konkrete Frage).
2. Der Subagent arbeitet read-only: keine Dateiänderungen, keine DB-Operationen, keine Deployments, keine Secrets ausgeben oder aus `.env`-Dateien lesen; Shell nur für read-only Git-Befehle. Er startet keine weiteren Subagents.
3. Warte auf das Ergebnis und prüfe, ob alle Befunde belegt sind. Ergänze nichts Unbelegtes. Ändere selbst keine Dateien.
4. Wenn der Subagent nicht gestartet werden kann, nenne die Ursache und liefere die bestmögliche Antwort ohne Delegation. Wenn der Scope fehlt oder unklar ist, frage gezielt nach bzw. nenne die getroffene Annahme.

Pflichtausgabe:
- Kurzfazit und klares Votum (FREIGABE / FREIGABE MIT BEDINGUNGEN / ABLEHNUNG)
- Quellen und Belege (Datei:Zeile oder URL)
- Befundtabelle: ID, Befund, Beleg, Status (bestätigt/Verdacht), Schweregrad, empfohlener Fix
- Annahmen
- Unsicherheiten
- Konkrete Empfehlungen mit Priorität
