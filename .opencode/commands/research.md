---
description: Parallele, quellenbasierte Recherche mit spezialisierten Subagents
agent: researcher
---

Recherchiere das folgende Thema für CTRLON.APP: $ARGUMENTS

Vorgehen:
1. Zerlege die Frage in klar getrennte Teilaspekte.
2. Starte mindestens drei `researcher`-Subagents PARALLEL (in derselben Runde, nicht nacheinander) mit unterschiedlichen Spezialisierungen, z. B.:
   - Primärquellen und offizielle Dokumentation
   - Repo- und Projektbelege (Datei:Zeile)
   - Kritische Gegenprüfung, Risiken und Alternativen
3. Optional: Starte zusätzlich einen `reviewer`-Subagent als Faktencheck.
4. Alle Subagents arbeiten read-only: keine Dateiänderungen, keine DB-Operationen, keine Deployments, keine Secrets, keine schreibenden Netzwerkzugriffe, keine Shell außer read-only Git-Befehlen. Subagents starten keine weiteren Subagents.
5. Warte auf alle Ergebnisse und synthetisiere sie zu einer belastbaren Antwort. Wenn ein Subagent nicht gestartet werden kann, nenne die Ursache und liefere die bestmögliche Antwort ohne Parallelität.

Pflichtausgabe:
- Kurzfazit
- Quellen (URL und/oder Datei:Zeile, jeweils mit Kernaussage)
- Annahmen
- Unsicherheiten und Wissenslücken
- Konkrete Empfehlungen
- Offene Fragen
