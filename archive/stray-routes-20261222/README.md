# Archivierte Stray-Routen (2026-12-22)

Diese beiden Dateien lagen als fremde, untracked Dateien im Arbeitsbaum und
haben den Produktions-Build (`next build`) blockiert. Sie wurden nicht gelöscht
und inhaltlich nicht verändert, sondern aus dem Next.js-Routenbaum
(`src/app/**`) in dieses Archiv verschoben. Zusätzlich sind sie in
`tsconfig.json` und `eslint.config.mjs` vom Tooling ausgeschlossen.

## Ursprüngliche Pfade und Prüfsummen (SHA-256)

| Ursprünglicher Pfad | Archivpfad | SHA-256 |
|---|---|---|
| `src/app/missions/page.tsx` | `archive/stray-routes-20261222/src/app/missions/page.tsx` | `0fb74566f65069df933ded476d3823840b6ef2dd4df7b7619267fecf466c8ade` |
| `src/app/app/api/missions/route.ts` | `archive/stray-routes-20261222/src/app/app/api/missions/route.ts` | `2496c44afcb7b0c0bd4f4eb45ae3e8d19810ca53aae9b8a1c59dd493d7c3a350` |

## Befund (Herkunft und Inhalte)

- Beide Dateien waren untracked (nicht in der Git-Historie) und stammen
  offensichtlich aus einem früheren, unvollständigen Entwurf (Zeitstempel
  2026-12-22 18:49/18:51).
- `src/app/missions/page.tsx`:
  - `export const revalidate = 0;` stand vor `"use client"` und ist mit
    `cacheComponents` inkompatibel.
  - Importierte `useRouter` in einer Datei, die Next als Server Component
    einstufte (Folge des `"use client"`-Platzierungsfehlers).
  - Rief eine falsche API-URL `/app/app/api/missions` auf, sendete camelCase-
    Felder (`taskType`/`costMode`) statt der vom Server erwarteten snake_case-
    Felder und navigierte zu einer nicht existierenden Route
    `/app/missions/[id]`.
  - Enthielt außerdem einen ungültigen Tailwind-Klassentippfehler
    (`transition:hover:bg-white/10`).
- `src/app/app/api/missions/route.ts`:
  - Lag unter `/app/app/api/missions` (nicht erreichbare Doppelung des
    bestehenden `/api/missions`-Endpunkts) und importierte zudem das nicht
    verwendete `createRateLimiter` (Lint-Warnung).
- Die funktionierende Mission-UI und -API liegen unverändert unter
  `src/app/app/missions/page.tsx` bzw. `src/app/api/missions/route.ts`.

## Wiederherstellung

Falls die fremde Arbeit wieder in den Routenbaum übernommen werden soll:
Datei an den ursprünglichen Pfad zurückverschieben und anschließend inhaltlich
überarbeiten (korrekte API-Pfade, Feldnamen und Client-Direktive). Die
Prüfsummen oben dienen zur Integritätskontrolle.
