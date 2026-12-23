import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Anmelden – CTRLON",
  description:
    "Melde dich bei CTRLON mit deiner E-Mail-Adresse an. Wir senden dir einen sicheren Anmeldelink.",
  alternates: { canonical: "/login" },
  robots: { index: false, follow: true },
};

export default function LoginLayout({ children }: { children: ReactNode }) {
  return children;
}
