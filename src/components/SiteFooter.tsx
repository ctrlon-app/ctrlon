import Link from "next/link";

export default function SiteFooter() {
  return (
    <footer className="relative z-10 border-t border-violet-400/20 py-8 text-center text-sm text-violet-100/50">
      © 2026 CTRLON-LABS ·{" "}
      <Link href="/impressum" className="underline hover:text-violet-200">
        Impressum
      </Link>{" "}
      ·{" "}
      <Link href="/datenschutz" className="underline hover:text-violet-200">
        Datenschutz
      </Link>{" "}
      ·{" "}
      <Link href="/kontakt" className="underline hover:text-violet-200">
        Kontakt
      </Link>{" "}
      ·{" "}
      <Link href="/login" className="underline hover:text-violet-200">
        Anmelden
      </Link>
    </footer>
  );
}
