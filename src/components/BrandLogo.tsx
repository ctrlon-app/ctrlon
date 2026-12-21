import Image from "next/image";
import Link from "next/link";

export default function BrandLogo() {
  return (
    <Link
      href="/"
      aria-label="CTRLON Startseite"
      className="absolute left-6 top-6 z-20 sm:left-10 sm:top-8"
    >
      <Image
        src="/logo.png"
        alt="CTRLON"
        width={400}
        height={400}
        priority
        className="h-auto w-40 drop-shadow-[0_0_30px_rgba(139,92,246,0.6)] transition hover:brightness-110 sm:w-56"
      />
    </Link>
  );
}
