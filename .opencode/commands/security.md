---
description: Sicherheitsprüfung mit Security-Spezialist und unabhängiger Gegenprüfung
agent: build
---

Prüfe den folgenden Sicherheits-Scope für CTRLON.APP: $ARGUMENTS

Vorgehen:
1. Starte PARALLEL (in derselben Runde, nicht nacheinander) den Subagent `security` für die Sicherheitsprüfung und den Subagent `reviewer` für eine unabhängige Gegenprüfung.
2. Übergib beiden den vollständigen Scope, die relevanten Dateien/Commits und den Hinweis, ausschließlich read-only zu arbeiten.
3. Beide Subagents dürfen keine Dateien ändern, keine DB-Operationen oder Deployments ausführen, keine Secrets ausgeben oder aus `.env`-Dateien lesen und keine schreibenden Netzwerkzugriffe machen. Shell nur für read-only Git-Befehle.
4. Warte auf beide Ergebnisse und führe sie zu einer Gesamtbewertung zusammen. Hebe Abweichungen zwischen den Prüfungen hervor. Wenn ein Subagent nicht gestartet werden kann, nenne die Ursache und liefere die bestmögliche Antwort ohne Parallelität.
5. Ändere selbst keine Dateien; liefere nur Befunde und Empfehlungen.

Pflichtausgabe:
- Kurzfazit und Risikoeinschätzung
- Quellen und Belege (Datei:Zeile oder URL)
- Befundtabelle: ID, Befund, Beleg, Status (bestätigt/Verdacht), Schweregrad, empfohlener Fix
- Annahmen
- Unsicherheiten
- Konkrete Empfehlungen mit Priorität und Freigabebedingungen
