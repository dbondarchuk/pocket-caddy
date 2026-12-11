import Image from "next/image";
import Link from "next/link";

const features = [
  {
    title: "Sites",
    body: "Create, edit, and import reverse-proxy hosts. Point DNS at Caddy and manage upstreams from one place.",
    href: "/docs/sites",
  },
  {
    title: "TLS & DNS-01",
    body: "Configure ACME email and DNS challenge providers so certificates renew without opening port 80.",
    href: "/docs/certs",
  },
  {
    title: "Auth modes",
    body: "Plain proxy, app OIDC, or forward auth with caddy-security and Pocket ID v2 or v3 - include and exclude paths as needed.",
    href: "/docs/sites/auth-modes",
  },
  {
    title: "Config & backups",
    body: "Inspect served certificates, review Caddy config snapshots, and store SQLite backups under your data directory.",
    href: "/docs/config",
  },
];

const guides = [
  {
    title: "Getting started",
    body: "Install Pocket-Caddy, connect Caddy over mTLS, and finish onboarding with Pocket ID.",
    href: "/docs/getting-started",
  },
  {
    title: "Sites",
    body: "Add reverse proxies, choose an auth mode, and apply changes to Caddy.",
    href: "/docs/sites",
  },
  {
    title: "DNS providers",
    body: "Store encrypted DNS credentials and push them into Caddy ACME DNS-01 config.",
    href: "/docs/dns",
  },
  {
    title: "Settings",
    body: "Public domain, Pocket ID, app auth policy, ACME email, and backups.",
    href: "/docs/settings",
  },
];

export function HomePage() {
  return (
    <div className="home">
      <main>
        <section className="hero ambient">
          <p className="eyebrow">Self-hosted Caddy control plane</p>
          <h1>Pocket-Caddy</h1>
          <p className="lede">
            Manage reverse-proxy sites, TLS (including DNS-01), DNS provider
            credentials, and Pocket ID auth over Caddy Remote Admin mTLS - with
            no agent on the Caddy host.
          </p>
          <div className="hero-actions">
            <Link
              className="button button-primary"
              href="/docs/getting-started"
            >
              Read the guides
            </Link>
            <a
              className="button button-secondary"
              href="https://github.com/dbondarchuk/pocket-caddy"
            >
              View on GitHub
            </a>
          </div>
          <figure className="hero-shot">
            <Image
              src="/img/landing/dashboard-app.png"
              alt="Pocket-Caddy dashboard showing Caddy connection status and sites"
              width={2504}
              height={1600}
              priority
              sizes="(max-width: 1200px) 100vw, 72rem"
            />
          </figure>
        </section>

        <section className="product-section" aria-labelledby="what-heading">
          <h2 id="what-heading">What you get</h2>
          <p className="section-lede">
            One UI for the Caddy Remote Admin API: sites, certificates, DNS
            modules, config snapshots, and Pocket ID v2 or v3 forward auth.
          </p>
          <div className="feature-grid">
            {features.map((feature) => (
              <Link
                key={feature.href}
                href={feature.href}
                className="feature-card"
              >
                <h3>{feature.title}</h3>
                <p>{feature.body}</p>
              </Link>
            ))}
          </div>
        </section>

        <section className="product-section" aria-labelledby="flow-heading">
          <h2 id="flow-heading">How it fits</h2>
          <pre className="flow-diagram" aria-label="Architecture diagram">
            {`Browser → Pocket-Caddy → Caddy Remote Admin (mTLS)
                      ↘ Pocket ID (API / OIDC)`}
          </pre>
        </section>

        <section
          className="product-section guides-section"
          aria-labelledby="guides-heading"
        >
          <h2 id="guides-heading">Guides</h2>
          <p className="section-lede">
            Step-by-step help for install, onboarding, and day-to-day site
            management.
          </p>
          <div className="guide-grid">
            {guides.map((guide) => (
              <Link key={guide.href} href={guide.href} className="guide-card">
                <h3>{guide.title}</h3>
                <p>{guide.body}</p>
              </Link>
            ))}
          </div>
        </section>
      </main>
      <footer className="home-footer">
        <p>
          Copyright © {new Date().getFullYear()} Pocket-Caddy. MIT licensed.
        </p>
        <a href="https://github.com/dbondarchuk/pocket-caddy">GitHub</a>
      </footer>
    </div>
  );
}
