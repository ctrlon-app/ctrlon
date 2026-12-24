import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const SITE_DESCRIPTION =
  "CTRLON bündelt Modelle, Agenten, Wissen und Workflows an einem Ort – transparent, nachvollziehbar und unter deiner Kontrolle.";

export const metadata: Metadata = {
  metadataBase: new URL("https://ctrlon.app"),
  title: "CTRLON – Control Your AI.",
  description: SITE_DESCRIPTION,
  applicationName: "CTRLON",
  keywords: [
    "CTRLON",
    "Kommandozentrale für KI",
    "KI-Modelle",
    "KI-Agenten",
    "Wissensmanagement",
    "Workflows",
  ],
  openGraph: {
    type: "website",
    locale: "de_DE",
    url: "/",
    siteName: "CTRLON",
    title: "CTRLON – Control Your AI.",
    description: SITE_DESCRIPTION,
    images: [
      {
        url: "/logo.png",
        width: 1125,
        height: 978,
        alt: "CTRLON – Control Your AI.",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "CTRLON – Control Your AI.",
    description: SITE_DESCRIPTION,
    images: ["/logo.png"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="de"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
