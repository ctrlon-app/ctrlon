# CTRLON Corporate Identity (verbindlich)

Referenz: Startseite `src/app/page.tsx`. Alle Seiten folgen diesem Stil.

## Marke
- Name: CTRLON, Claim: "Control Your AI."
- Logo: `/public/logo.png`, immer links oben auf jeder Seite
- Komponente: `src/components/BrandLogo.tsx` (mobil w-40, ab sm w-56)
- Tonalität: du-Ansprache, klar, selbstbewusst, deutsch

## Farben
- Hintergrund: `bg-[#0B0820]`
- Karten: `bg-[#0F0A26]/95`, Rand `border-violet-300/20`
- Text: `text-white`, gedämpft `text-white/60`
- Akzent: Violett nach Fuchsia (`violet-400/500` bis `fuchsia-400/500`)
- Verlaufstext: `bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent`
- Fehler: `red-300` auf `red-500/10`

## Effekte
- Glow-Flächen mit `blur-[140px]`: violet-600/30 oben mittig, fuchsia-600/15 rechts, indigo-600/20 links
- Karten: Rand-Glow `absolute -inset-px rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 opacity-30 blur-md`
- Icon-Kacheln: `border-violet-300/20 bg-gradient-to-br from-violet-500/30 to-fuchsia-500/20 shadow-[0_0_30px_rgba(139,92,246,0.35)]`

## Komponenten
- Primärer Button: `rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-7 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 hover:brightness-110`
- Eingabefelder: `rounded-xl border-violet-300/20 bg-white/5`, Fokus `border-violet-400 ring-violet-500/30`
- Label-Kopfzeile: `text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70`
- Überschriften: weiß, ein Wortteil im Verlaufstext

## Unverändert lassen
- Impressum und Datenschutzerklärung
- Kontakt: hello@ctrlon.app

## Logo-Platzierung (verbindlich)
- Startseite: Logo mittig, groß (Schriftzug + Slogan)
- Alle anderen Seiten: Logo links oben, führt zur Startseite
- Login: `BrandLogo` (Wortmarke mit Slogan)
- App/Chat: nur Icon `/public/ai-logo.png` (transparent), `h-[4.5rem] sm:h-24`
- Navigation oder Konto-Links stehen rechts oben

## Glow-Standard (verbindlich)
Hintergrund `bg-[#0B0820]`, drei Flecken mit `blur-[140px]`, `pointer-events-none`:
- Startseite: violet-600/40 (h-[650px] w-[1000px], oben mittig), fuchsia-600/35 und indigo-600/40 (je 700x700 px, seitlich weiter unten). Dezenter als App, weil die Seite lang ist und viel Inhalt trägt.
- App/Chat: violet-600/60 (h-[700px] w-[1000px], oben mittig), fuchsia-600/35 rechts, indigo-600/40 links (je 600x600 px)
- Login: Referenz für die Intensität, kräftiges Violett, Karte mit Rand-Glow
- Eingabefeld/Karten-Glow: `shadow-[0_0_60px_rgba(139,92,246,0.45)]`
- Regel: Der Glow soll sichtbar sein, aber nie flächig wirken. Bei Zweifel eher dezenter.
