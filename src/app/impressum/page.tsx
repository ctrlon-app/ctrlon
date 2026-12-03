import Link from "next/link";

export const metadata = {
  title: "Impressum – CTRLON",
};

export default function ImpressumPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 text-neutral-200">
      <Link href="/" className="text-sm text-neutral-400 hover:text-white">
        ← Zurück
      </Link>

      <h1 className="mt-6 text-3xl font-semibold text-white">Impressum</h1>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">
          Angaben gemäß § 5 DDG
        </h2>
        <p>CTRLON (Projekt in Gründung)</p>
        <p>Betrieben von: CTRLON LABS</p>
        <p>Berlin</p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">Kontakt</h2>
        <p>E-Mail: hello@ctrlon.app</p>
        <p>Website: https://www.ctrlon.app</p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">
          Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV
        </h2>
        <p>CTRLON LABS, Anschrift wie oben</p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">
          Streitbeilegung
        </h2>
        <p>
          Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungs-
          verfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">Haftung für Inhalte</h2>
        <p>
          Als Diensteanbieter sind wir für eigene Inhalte auf diesen Seiten nach
          den allgemeinen Gesetzen verantwortlich. Bei Bekanntwerden von
          Rechtsverletzungen entfernen wir entsprechende Inhalte umgehend.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">Haftung für Links</h2>
        <p>
          Für Inhalte externer Seiten, auf die wir verlinken, sind ausschließlich
          deren Betreiber verantwortlich. Zum Zeitpunkt der Verlinkung waren
          keine Rechtsverstöße erkennbar.
        </p>
      </section>
    </main>
  );
}
