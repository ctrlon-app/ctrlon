---
description: Reproduzierbare Bewertung von Modellen, Agenten, Prompts oder Änderungen
agent: build
---

Benchmarke den folgenden Scope für CTRLON.APP: $ARGUMENTS

Vorgehen:
1. Starte den Subagent `benchmark` mit dem vollständigen Scope.
2. Lege vor der Bewertung eine transparente Rubrik mit Kriterien und Gewichtung fest (z. B. Korrektheit, Vollständigkeit, Quellenqualität, Latenz, Kosten, Robustheit).
3. Der Subagent arbeitet ohne Dateiänderungen, ohne DB-Operationen, ohne Deployments und ohne Secrets. Schreibende Shell-Befehle sind untersagt; read-only Git-Befehle sind erlaubt. Er startet keine weiteren Subagents.
4. Wenn keine Messdaten vorliegen, sind Schätzungen klar als solche zu kennzeichnen und durch einen konkreten Messplan zu ergänzen. Erfinde keine Messwerte. Ändere selbst keine Dateien.
5. Wenn der Subagent nicht gestartet werden kann, nenne die Ursache und liefere die bestmögliche Antwort ohne Delegation.

Pflichtausgabe:
- Kurzfazit und Gesamtergebnis
- Quellen und Belege (Datei:Zeile oder URL)
- Rubrik und Gewichtung
- Annahmen
- Unsicherheiten und Limitierungen
- Ergebnisse pro Kriterium (Messwert oder klar gekennzeichnete Schätzung)
- Konkrete Empfehlungen
