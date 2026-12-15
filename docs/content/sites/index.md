---
description: Manage Caddy reverse-proxy sites from Pocket-Caddy - hosts, upstreams, auth, and apply.
---

# Sites

Sites are reverse-proxy definitions: one or more hosts, an upstream, TLS mode, and an auth mode. Pocket-Caddy writes them into Caddy config when you apply pending changes.

![Sites list](/img/sites/sites-list.png)

## What you can do

- **[Create or edit a site](/docs/sites/creating-a-site)** - proxy or redirect, every field, TLS, and auth.
- **[Auth modes](/docs/sites/auth-modes)** - none, app OIDC (bootstrap), or forward auth with path rules.
- **[Import from NPM](/docs/sites/importing)** - upload Nginx Proxy Manager `database.sqlite` and map hosts.

If **Manage** opens a read-only form, see [Review a saved site while offline](/docs/troubleshooting/caddy-offline#review-a-saved-site-while-offline).

### Good to know

- Unapplied edits show in the pending bar until you apply them to Caddy.
- Secrets (OIDC client secrets, DNS credentials) are encrypted at rest and not returned to the UI after create (except the one-time OIDC secret display).
