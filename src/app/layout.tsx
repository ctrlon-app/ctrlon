import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const jetBrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://www.ctrlon.app"),
  title: {
    default: "CTRLON – Your World. One Intelligence.",
    template: "%s | CTRLON",
  },
  description:
    "Die Kommandozentrale für deine KI: CTRLON organisiert Modelle, Agenten und digitale Arbeit in nachvollziehbaren Missionen.",
  applicationName: "CTRLON",
  openGraph: {
    type: "website",
    url: "https://www.ctrlon.app",
    siteName: "CTRLON",
    title: "CTRLON – Your World. One Intelligence.",
    description:
      "Du gibst das Ziel vor. CTRLON organisiert den Weg – modellunabhängig, kontrolliert und nachvollziehbar.",
    locale: "de_DE",
  },
  twitter: {
    card: "summary_large_image",
    title: "CTRLON – Your World. One Intelligence.",
    description:
      "Die Kommandozentrale für deine KI-Modelle, Agenten und digitale Arbeit.",
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="de"
      className={[spaceGrotesk.variable, inter.variable, jetBrainsMono.variable, "h-full antialiased"].join(" ")}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
