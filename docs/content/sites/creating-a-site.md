---
description: Create or edit a Pocket-Caddy proxy or redirect site - every field, TLS switches, advanced options, and save/apply.
---

# Create or edit a site

Sites are either a **Proxy** (reverse proxy to an upstream) or a **Redirect** (HTTP redirect to another URL). Create and edit use the same fields; edit also has a danger zone to delete the site.

## Before you start

- Onboarding is complete and Caddy is connected.
- DNS for the hostname points (or will point) at your Caddy host.
- For new wildcard TLS, a DNS-01 provider is configured under **[DNS](/docs/dns)**.

## Create a site

1. Open **Sites** and click **Create site** (or go to `/sites/new`).
2. Choose **Kind**: **Proxy** or **Redirect**.
3. Fill the fields below, then click **Create site**.
4. If the pending bar appears, **Apply** to push the config to Caddy.

## Edit a site

1. Open **Sites** and click a host (or **Manage**).
2. Change any fields, then **Save**. Unsaved edits show a bar at the bottom with **Discard** / **Save**.
3. **Apply** pending changes when prompted.
4. To remove the site, type the hostname under **Danger zone** and click **Delete site**.

Edit keeps the hostname open in the header and links out to `https://<hostname>`.

![Edit proxy site with Advanced and Authentication](/img/sites/site-edit.png)

## Name

| Field | Description |
| --- | --- |
| **Icon** | Shown on the sites list. Synced to the Pocket ID OIDC client on save when auth is enabled. |
| **Display name** | Friendly label in the UI (for example `Grafana`). |

## Site details - Proxy

Use **Proxy** when Caddy should reverse-proxy to an internal app.

![Create proxy site form](/img/sites/site-create.png)

| Field | Description |
| --- | --- |
| **Kind** | **Proxy** |
| **Hostname** | Public hostname clients use (for example `grafana.home.arpa`). |
| **Upstream** | Scheme (`http` / `https`) plus internal `host:port` (or URL). The scheme is used for TLS to the upstream. |
| **Site enabled** | When off, Caddy responds with **503** for this hostname. |
| **SSL certificate** | Automatic HTTPS / ACME for this hostname. |
| **Force SSL** | Redirect HTTP to HTTPS for this hostname. |
| **HSTS enabled** | Send `Strict-Transport-Security` (requires **Force SSL**). |
| **WebSockets support** | Allow WebSocket upgrades through the reverse proxy. |
| **TLS certificate** | How the cert is obtained (see [TLS certificate](#tls-certificate)). Only shown when **SSL certificate** is on. |

### Advanced (proxy only)

On create, open **Advanced**. On edit, **Advanced** is its own card. Redirect sites do not have this section.

![Advanced: root redirect and forwarded identity headers](/img/sites/site-advanced.png)

| Field | Description |
| --- | --- |
| **Redirect / to** | If set, requests to `/` redirect to this path (for example `/admin` for Pi-hole, or `/login`). Leave empty to proxy `/` as usual. |
| **Custom request headers** | Extra headers Caddy sends to the upstream. Values may use Caddy placeholders such as `{http.auth.user.email}`. |
| **Add forwarded identity headers** | Inserts a preset of Pocket ID claim headers (see table below). Useful with **Forward auth** so the app learns who signed in. Re-applying updates matching header names to the preset values. |
| **Preview as me** | Shows approximate header values for your current admin session (not a live upstream request). |

**Add forwarded identity headers** preset:

| Header | Caddy placeholder |
| --- | --- |
| `X-Forwarded-User` | `{http.auth.user.username}` |
| `X-Forwarded-Groups` | `{http.auth.user.groups}` |
| `X-Forwarded-Email` | `{http.auth.user.email}` |
| `X-Forwarded-Name` | `{http.auth.user.name}` |

NPM import can also attach these when Authentik forward-auth hosts are mapped - see **[Import from NPM](/docs/sites/importing)**.

### Authentication (proxy only)

Choose how visitors are authenticated before traffic reaches the upstream. Full mode docs: **[Auth modes](/docs/sites/auth-modes)**.

| Field | Description |
| --- | --- |
| **Auth mode** | **No authentication**, **App has its own OIDC**, or **Forward auth via caddy-security + Pocket ID**. |
| **Bootstrap Pocket ID OIDC client** | For app OIDC: create/update a Pocket ID client for this hostname (secret shown once). |
| **OIDC callback URLs** | Redirect URIs registered on the Pocket ID client for the app. |
| **OIDC client** | For forward auth: pick an existing Pocket ID client or create a new one. |
| **Protect mode** | Forward auth: all paths, only matching paths, or all except matching paths. |
| **Path patterns** | One prefix pattern per line when protect mode is include/exclude (for example `/admin/*`). |
| **Allowed groups** | Restrict the Pocket ID OIDC client to these groups. Empty = any authenticated user. |

## Site details - Redirect

Use **Redirect** when the hostname should send browsers to another URL (old name to new name, vanity host, and so on). Redirect sites do not have upstream, WebSockets, Advanced, or Authentication.

![Create redirect site form](/img/sites/site-create-redirect.png)

![Edit redirect site](/img/sites/site-edit-redirect.png)

| Field | Description |
| --- | --- |
| **Kind** | **Redirect** |
| **Hostname** | Public hostname that receives the request. |
| **Target URL** | Destination URL (for example `https://grafana.home.arpa`). |
| **Preserve path & query** | When on, path and query from the request are appended to the target. |
| **Status code** | `301` Permanent, `302` Found, `307` Temporary, or `308` Permanent. |
| **Site enabled** | When off, Caddy responds with **503** for this hostname. |
| **SSL certificate** / **Force SSL** / **HSTS** | Same meaning as for proxy sites. |
| **TLS certificate** | Same options as for proxy (when SSL is on). |

## TLS certificate

Shown when **SSL certificate** is enabled.

| Option | Description |
| --- | --- |
| **New certificate for this host** | Issue a new ACME cert for the hostname. |
| **Existing certificate for this host** | Reuse a Caddy automation policy that already lists this hostname. |
| **New wildcard for this domain** | Issue `*.domain` (needs a DNS-01 provider under **DNS**). |
| **Existing wildcard** | Reuse an existing wildcard automation policy that covers this host. |

Without a DNS provider saved, new wildcard options stay disabled.

## What happens next

- [Auth modes](/docs/sites/auth-modes)
- [Certificates](/docs/certs)
- [DNS providers](/docs/dns)

### Good to know

- Changing **Kind** between proxy and redirect clears kind-specific fields (upstream vs target URL).
- OIDC client secrets are shown once after create/update when Pocket-Caddy bootstraps the client - copy them immediately.
- Env-seeded settings do not overwrite values you save in the UI.
