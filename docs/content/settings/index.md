---
description: Configure Pocket-Caddy authentication, public domain, core URLs, ACME email, and database backups.
---

# Settings

Settings control the Pocket-Caddy control plane itself - not individual proxy sites. Open **Settings** in the sidebar after onboarding.

Env variables only seed initial values. Once you save in the UI, those values live in SQLite and are not overwritten by env on restart.

![Settings page overview](/img/settings/settings.png)

## Before you start

- Onboarding is complete (Caddy connected, Pocket ID URL + API key saved).
- For a public hostname: DNS for that name points at your Caddy host, and you preferably have a DNS-01 provider under **[DNS](/docs/dns)**.
- For ACME certificates: set an **ACME email** under Application before switching domain or creating new site certs.

## Authentication

Protect the Pocket-Caddy UI with Pocket ID. Site-level visitor auth (forward auth / app OIDC) is configured per site - see **[Auth modes](/docs/sites/auth-modes)**.

![Authentication: OIDC client, group, provision, require sign-in](/img/settings/settings-auth.png)

| Field / action | Description |
| --- | --- |
| **OIDC client** | Existing Pocket ID client, or **Create new OIDC client**. |
| **Allowed group** | Optional Pocket ID group that may sign in. Empty = any authenticated user. |
| **Provision OIDC client** / **Save / re-link OIDC client** | Creates or updates the Pocket ID client for Pocket-Caddy. Callback / launch URL comes from the URL you are browsing. |
| **Test Pocket ID login** | Starts the OIDC login flow. Required before you can turn auth on. |
| **Require Pocket ID sign-in** | When on, the UI and API require a verified Pocket ID session (fail-closed). Disabled until a successful test login verifies OIDC. |

### Typical flow

1. Confirm Pocket ID URL and API key under **Application** (or from onboarding).
2. Pick **Create new OIDC client** (or an existing client), optionally set **Allowed group**.
3. Click **Provision OIDC client**.
4. Click **Test Pocket ID login** and complete sign-in.
5. Turn on **Require Pocket ID sign-in**.

Badge meanings: **not set up**, **OIDC ready**, **verified / not enforced**, **enabled**.

### Good to know

- If public domain is empty, provisioning uses the origin you currently have open in the browser.
- With auth enabled and OIDC unverified or Pocket ID unreachable, there is no anonymous fallback - fix Pocket ID or disable auth from a still-valid session when possible.
- Re-linking after a domain change updates callbacks; prefer **Public domain** so Caddy and Pocket ID stay aligned.

## Public domain

Use this when you finished setup on an IP or local URL and want HTTPS on a real DNS name. The switch creates/updates a Caddy reverse-proxy site for Pocket-Caddy (`pocketcaddy_proxy`), saves `https://<hostname>` as the public URL, and **adds** the public OIDC callback without removing existing IP/local callbacks.

![Public domain: hostname, upstream, DNS, TLS](/img/settings/settings-public-domain.png)

| Field | Description |
| --- | --- |
| **Public hostname** | DNS name browsers will use (for example `pocket-caddy.home.arpa`). |
| **App upstream** | Where Caddy reaches the Pocket-Caddy process (`host:port` or URL). Often `host.docker.internal:8080` or a LAN IP. |
| **DNS provider (for TLS)** | **Auto** (saved DNS provider, else HTTP-01), **None** (HTTP-01 / automatic HTTPS), or a configured provider from **DNS**. Homelab setups usually want DNS-01. |
| **TLS certificate** | Cert mode for the Pocket-Caddy public hostname (new / existing host or wildcard). Per-site challenge and email override live on the site form - see **[Create or edit a site](/docs/sites/creating-a-site#tls-certificate)**. |

### Typical flow

1. Point DNS at your Caddy host.
2. Save ACME email under **Application** and a DNS provider under **[DNS](/docs/dns)** when you want reliable TLS.
3. Enter **Public hostname** and **App upstream**.
4. Choose DNS provider and TLS certificate mode.
5. Click **Switch to public domain** (or **Update public domain** if already set).
6. Open the public URL, **Test Pocket ID login**, then re-enable **Require Pocket ID sign-in** if it was on.

### Good to know

- Badge **IP / local** means the saved public URL still looks like an IP or localhost. **proxy ready** means the Caddy proxy site for Pocket-Caddy is in place.
- HTTP-01 needs port 80 reachable from the public internet; DNS-01 does not.
- Prefer this switch over hand-editing **Pocket-Caddy public URL** so the proxy site and OIDC callbacks stay in sync.

## Application

Core connection URLs and ACME contact email. Secrets (client certs, Pocket ID API key, OIDC client secret) are never shown as values - only which keys are present.

![Application: public URL, Caddy admin, Pocket ID, ACME email](/img/settings/settings-application.png)

| Field | Description |
| --- | --- |
| **Pocket-Caddy public URL** | Base URL used for OIDC callbacks. Prefer **Public domain** above instead of typing this by hand. |
| **Caddy Admin URL** | Remote Admin API URL Pocket-Caddy uses (for example `https://caddy.example.com:2021`). Must be reachable from the Pocket-Caddy server. |
| **Pocket ID URL** | Base URL of your Pocket ID instance (v2 or v3). Pocket-Caddy detects the admin API. |
| **ACME email** | Contact email for certificate issuance / renewal notices. Required before issuing new certs. |
| **Secrets present** | Read-only list of stored secret keys (for example `caddyClientCert`, `pocketIdApiKey`). |
| **Save** | Persists the fields above to SQLite. |

Changing Caddy or Pocket ID URLs here does not re-run onboarding bootstrap; it only updates the saved endpoints.

Pocket ID v3 admin calls use `/api/admin`. v2 uses `/api/oidc/clients` and `/api/user-groups`. Sign-in stays on `/api/oidc`. On v3, callback URLs must be `https://` unless they target localhost (`ALLOW_INSECURE_CALLBACK_URLS=true` on Pocket ID relaxes that).

## Database backups

Creates SQLite snapshots under `$APP_DATA_DIR/backups` (default `./data/backups` relative to the Pocket-Caddy process).

![Database backups: create and list](/img/settings/settings-backups.png)

1. Open **Settings** and scroll to **Database backups**.
2. Click **Create backup**.
3. Confirm the new `pocket-caddy-<timestamp>.db` file appears in the list.

You can also copy `pocket-caddy.db` from the data directory while writes are stopped, or use the backup API. Restore by replacing the live DB with a snapshot (stop Pocket-Caddy first).

## What happens next

- [Auth modes](/docs/sites/auth-modes) for per-site visitor auth
- [DNS providers](/docs/dns) for DNS-01 TLS
- [Certificates](/docs/certs)
- [Create or edit a site](/docs/sites/creating-a-site)

### Good to know

- Anonymous / unauthenticated setup is limited to private networks unless `SETUP_SECRET` is set.
- Auth enabled + broken Pocket ID means the control plane stays locked until OIDC works again.
- Env-seeded settings do not overwrite values you save in the UI.
