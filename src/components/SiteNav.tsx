import Link from "next/link";

const LINKS = [
  { href: "/funktionen", label: "Funktionen" },
  { href: "/konzept", label: "Konzept" },
  { href: "/beispiel", label: "Beispiel" },
  { href: "/kontakt", label: "Kontakt" },
];

export default function SiteNav() {
  return (
    <nav
      aria-label="Hauptnavigation"
      className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2 text-sm"
    >
      {LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className="text-violet-300 transition hover:text-violet-200"
        >
          {link.label}
        </Link>
      ))}
      <Link
        href="/login"
        className="rounded-lg border border-violet-300/25 bg-white/5 px-3 py-1.5 font-medium text-violet-100 transition hover:bg-white/10"
      >
        Anmelden
      </Link>
    </nav>
  );
}
