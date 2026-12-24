import type { Metadata } from "next";
import ContactForm from "@/components/ContactForm";
import PublicPageShell from "@/components/PublicPageShell";

export const metadata: Metadata = {
  title: "Kontakt – CTRLON",
  description:
    "Fragen zu CTRLON, Early Access oder Zusammenarbeit? Schreib uns über das Kontaktformular oder per E-Mail an hello@ctrlon.app.",
  alternates: { canonical: "/kontakt" },
};

const gradientText =
  "bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent";

export default function KontaktPage() {
  return (
    <PublicPageShell>
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
        Kontakt
      </p>
      <h1 className="text-3xl font-bold leading-tight sm:text-4xl">
        Schreib <span className={gradientText}>uns.</span>
      </h1>
      <p className="mt-4 leading-relaxed text-violet-100/70">
        Fragen zu CTRLON, Early Access oder Zusammenarbeit? Nutze das Formular
        oder schreib uns direkt an{" "}
        <a
          href="mailto:hello@ctrlon.app"
          className="text-violet-300 underline hover:text-violet-200"
        >
          hello@ctrlon.app
        </a>
        .
      </p>

      <div className="mt-10">
        <ContactForm />
      </div>
    </PublicPageShell>
  );
}
