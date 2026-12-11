---
description: Install Pocket-Caddy, connect Caddy over mTLS, and finish Pocket ID and app auth setup.
---

# Getting started

Pocket-Caddy is a self-hosted UI for Caddy Remote Admin. You run it next to (or near) your Caddy host, connect with mTLS, then manage sites, TLS, DNS providers, and Pocket ID auth from the browser.

## Path

1. **[Install](/docs/getting-started/install)** - Docker Compose or local Node, with a persistent data volume.
2. **[Onboarding](/docs/getting-started/onboarding)** - connect Caddy, connect Pocket ID, optionally enable app auth.
3. **[Sites](/docs/sites)** - create your first reverse proxy and apply config.

![Dashboard after setup](/img/dashboard/dashboard.png)

### Good to know

- Env vars **seed** SQLite only when a key was never saved. Values you set in the UI win on restart.
- Caddy Remote Admin is experimental; target **Caddy 2.9.x** for docs and testing.
- Keep **auth disabled** until Pocket ID login has been tested.
- Pocket ID **v2 and v3** both work. Pocket-Caddy detects the admin API from the URL you save. See **[Onboarding](/docs/getting-started/onboarding)**.
