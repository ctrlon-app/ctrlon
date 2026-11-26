import Link from "next/link";

export const metadata = {
  title: "Datenschutzerklärung – CTRLON",
};

export default function DatenschutzPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 text-neutral-200">
      <Link href="/" className="text-sm text-neutral-400 hover:text-white">
        ← Zurück
      </Link>

      <h1 className="mt-6 text-3xl font-semibold text-white">
        Datenschutzerklärung
      </h1>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">1. Verantwortlicher</h2>
        <p>
          [VOR- UND NACHNAME], [STRASSE HAUSNUMMER, PLZ ORT], Deutschland
          <br />
          E-Mail: ctrlonapp@gmail.com
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">
          2. Hosting und Server-Logfiles
        </h2>
        <p>
          Diese Website wird bei Vercel Inc., 440 N Barranca Ave #4133, Covina,
          CA 91723, USA, gehostet. Beim Aufruf werden technisch notwendige Daten
          verarbeitet, zum Beispiel IP-Adresse, Datum und Uhrzeit, aufgerufene
          Seite und Browsertyp. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO
          (berechtigtes Interesse an einem sicheren und stabilen Betrieb). Mit
          Vercel besteht ein Vertrag zur Auftragsverarbeitung nach Art. 28
          DSGVO. Eine Übermittlung in die USA stützt sich auf geeignete
          Garantien, insbesondere Standardvertragsklauseln beziehungsweise das
          EU-US Data Privacy Framework.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">3. Warteliste</h2>
        <p>
          Wenn du dich für die Warteliste einträgst, speichern wir deine
          E-Mail-Adresse sowie deine freiwilligen Angaben (Name, geplante
          Nutzung, Interessen). Wir nutzen diese Daten, um dich über den Start
          von CTRLON zu informieren. Rechtsgrundlage ist deine Einwilligung
          nach Art. 6 Abs. 1 lit. a DSGVO, die du durch das Absenden des
          Formulars erteilst. Du kannst sie jederzeit mit Wirkung für die
          Zukunft widerrufen, etwa per E-Mail an ctrlonapp@gmail.com.
        </p>
        <p>
          Wir speichern die Daten, bis du die Einwilligung widerrufst oder der
          Zweck entfällt, spätestens jedoch 24 Monate nach dem Eintrag, sofern
          CTRLON bis dahin nicht gestartet ist.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">
          4. Datenbank (Supabase)
        </h2>
        <p>
          Die Wartelisten-Daten werden in einer Datenbank von Supabase Inc.
          gespeichert. Mit Supabase besteht ein Vertrag zur
          Auftragsverarbeitung nach Art. 28 DSGVO. Bei einer Übermittlung in
          Drittländer stützen wir uns auf Standardvertragsklauseln.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">5. Domain und DNS</h2>
        <p>
          Die Domain wird über IONOS SE, Elgendorfer Str. 57, 56410 Montabaur,
          verwaltet. Dabei werden DNS-Anfragen zur Auflösung der Domain
          verarbeitet.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">
          6. Cookies und Tracking
        </h2>
        <p>
          Wir setzen keine Cookies zu Analyse- oder Werbezwecken ein und
          verwenden keine Tracking-Dienste.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">7. Deine Rechte</h2>
        <p>
          Du hast das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16),
          Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18),
          Datenübertragbarkeit (Art. 20) und Widerspruch (Art. 21). Wende dich
          dafür an ctrlonapp@gmail.com. Außerdem hast du das Recht, dich bei
          einer Datenschutzaufsichtsbehörde zu beschweren.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-lg font-medium text-white">8. Aktualität</h2>
        <p>
          Wir passen diese Erklärung an, wenn sich unsere Angebote oder die
          Rechtslage ändern.
        </p>
      </section>
    </main>
  );
}
