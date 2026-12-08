import { docsNavbar, docsNextThemes } from "@/components/docs-navbar";
import { Footer, Layout } from "nextra-theme-docs";
import { getPageMap } from "nextra/page-map";
import type { ReactNode } from "react";

const footer = (
  <Footer>
    <div className="docs-footer">
      <nav className="docs-footer-links" aria-label="Footer">
        <a href="/docs/getting-started">Getting started</a>
        <a href="/docs/sites">Sites</a>
        <a href="/docs/settings">Settings</a>
        <a href="https://github.com/dbondarchuk/pocket-caddy">GitHub</a>
      </nav>
      <p>Copyright © {new Date().getFullYear()} Pocket-Caddy.</p>
    </div>
  </Footer>
);

export default async function DocsLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Layout
      navbar={docsNavbar}
      pageMap={await getPageMap("/docs")}
      footer={footer}
      editLink={null}
      feedback={{ content: null }}
      sidebar={{ defaultOpen: true }}
      nextThemes={docsNextThemes}
    >
      {children}
    </Layout>
  );
}
