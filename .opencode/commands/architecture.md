---
description: Architekturanalyse mit dem Architect-Subagent
agent: build
---

Analysiere die folgende Architekturfrage für CTRLON.APP: $ARGUMENTS

Vorgehen:
1. Starte den Subagent `architect` mit dem vollständigen Scope und relevanten Dateien/Commits.
2. Bei Bedarf an externer Doku oder Faktenbasis darfst du zusätzlich parallel den Subagent `researcher` starten.
3. Subagents arbeiten read-only: keine Dateiänderungen, keine DB-Operationen, keine Deployments, keine Secrets ausgeben oder aus `.env`-Dateien lesen; Shell nur für read-only Git-Befehle. Subagents starten keine weiteren Subagents.
4. Warte auf alle Ergebnisse und synthetisiere sie. Ändere selbst keine Dateien. Wenn ein Subagent nicht gestartet werden kann, nenne die Ursache und liefere die bestmögliche Antwort ohne Parallelität.

Pflichtausgabe:
- Kurzfazit
- Quellen und Belege (Datei:Zeile oder URL)
- Architekturvorschlag bzw. ADR-Entwurf mit Trade-offs
- Annahmen
- Unsicherheiten und Risiken
- Konkrete Empfehlungen mit Priorität und Aufwand
- Offene Entscheidungen
