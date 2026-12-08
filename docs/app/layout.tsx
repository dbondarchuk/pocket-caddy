import type { Metadata } from "next";
import { DM_Sans, Geist_Mono } from "next/font/google";
import "nextra-theme-docs/style.css";
import { Head } from "nextra/components";
import type { ReactNode } from "react";
import "./globals.css";

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://docs.pocket-caddy.dev"),
  title: {
    default: "Pocket-Caddy Docs",
    template: "%s | Pocket-Caddy Docs",
  },
  description:
    "Self-hosted control plane for Caddy: manage reverse-proxy sites, TLS, DNS providers, and Pocket ID auth over Remote Admin mTLS.",
  applicationName: "Pocket-Caddy Docs",
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    siteName: "Pocket-Caddy Docs",
    locale: "en_US",
    type: "website",
  },
  icons: {
    icon: "/favicon.svg",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <Head />
      <body className={`${dmSans.variable} ${geistMono.variable}`}>
        {children}
      </body>
    </html>
  );
}
