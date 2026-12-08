import { docsNavbar, docsNextThemes } from "@/components/docs-navbar";
import { HomePage } from "@/components/home-page";
import type { Metadata } from "next";
import { Layout } from "nextra-theme-docs";
import { getPageMap } from "nextra/page-map";

export const metadata: Metadata = {
  title: "Pocket-Caddy",
  description:
    "Self-hosted Caddy control plane for reverse proxies, TLS, DNS providers, and Pocket ID auth - no agent on the Caddy host.",
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default async function Page() {
  return (
    <Layout
      navbar={docsNavbar}
      pageMap={await getPageMap("/docs")}
      nextThemes={docsNextThemes}
      editLink={null}
      feedback={{ content: null }}
    >
      <HomePage />
    </Layout>
  );
}
