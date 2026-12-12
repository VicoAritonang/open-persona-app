import type { Metadata } from "next";
import { Instrument_Sans, Martian_Mono } from "next/font/google";
import "./globals.css";

const mono = Martian_Mono({ subsets: ["latin"], axes: ["wdth"], variable: "--font-mono", display: "swap" });
const body = Instrument_Sans({ subsets: ["latin"], variable: "--font-body", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://open-persona.vicoworks.com"),
  title: { default: "OpenPersona: grow a knowledge graph, ship it as one file", template: "%s · OpenPersona" },
  description:
    "Compile your documents into a knowledge graph of cited rules, procedures and concepts, freeze it into a .persona pack, run it in Go, Docker or the cloud, and share it on the Hub.",
  openGraph: { type: "website", siteName: "OpenPersona" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${mono.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
