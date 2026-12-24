---
description: Entwickelt Innovationsoptionen mit parallelen spezialisierten Subagents
agent: innovator
---

Entwickle Innovations- und Verbesserungsoptionen für folgendes Ziel bei CTRLON.APP: $ARGUMENTS

Vorgehen:
1. Schärfe Ziel, Zielgruppe, Rahmenbedingungen und Erfolgskriterien.
2. Starte PARALLEL (in derselben Runde, nicht nacheinander):
   - mindestens drei `innovator`-Subagents mit getrennten Perspektiven (z. B. Nutzerwert, technische Machbarkeit, Differenzierung/Geschäftsmodell, Risiko/Ethik),
   - einen `researcher`-Subagent für die Fakten- und Quellenbasis,
   - einen `reviewer`-Subagent als Red Team gegen Annahmen und Risiken.
3. Alle Subagents arbeiten read-only: keine Dateiänderungen, keine DB-Operationen, keine Deployments, keine Secrets, keine schreibenden Netzwerkzugriffe, keine Shell außer read-only Git-Befehlen. Subagents starten keine weiteren Subagents.
4. Warte auf alle Ergebnisse und synthetisiere sie zu einem bewerteten Optionsraum. Wenn ein Subagent nicht gestartet werden kann, nenne die Ursache und liefere die bestmögliche Antwort ohne Parallelität.

Pflichtausgabe:
- Kurzfazit
- Quellen und Belege (URL und/oder Datei:Zeile)
- Annahmen
- Unsicherheiten
- Optionen mit Nutzen, Aufwand, Risiko und Evidenz
- Konkrete Empfehlungen mit Priorität
- Offene Entscheidungen
