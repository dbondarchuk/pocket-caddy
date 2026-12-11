---
description: Choose and configure site auth - none, app OIDC with Pocket ID bootstrap, or forward auth with caddy-security path rules.
---

# Auth modes

Each **proxy** site picks how visitors are authenticated before traffic reaches the upstream. Set this under **Authentication** on create or edit (**Sites** > open a host). Redirect sites have no auth mode.

| Mode | UI label | What happens |
| --- | --- | --- |
| `none` | **No authentication** | Plain reverse proxy. Anyone who can reach the hostname gets the upstream. |
| `app_oidc` | **App has its own OIDC** | The upstream app talks to Pocket ID (or another IdP) itself. Pocket-Caddy can bootstrap a Pocket ID OIDC client and copy the secret once. Caddy does not gate requests. |
| `forward_auth` | **Forward auth via caddy-security + Pocket ID** | Caddy (via `caddy-security`) requires a Pocket ID login before proxying. Optional path include/exclude and group limits. |

Advanced headers and root redirect live on the site form - see **[Create or edit a site](/docs/sites/creating-a-site#advanced-proxy-only)**.

## Before you start

- Pocket ID is connected (onboarding or **Settings**).
- For **forward auth**, Caddy must be built with [`caddy-security`](https://github.com/greenpau/caddy-security).
- Do **not** put forward auth in front of Pocket ID itself.

## No authentication

1. Open the site and set **Auth mode** to **No authentication**.
2. **Save**, then **Apply** if pending.

Use this for public apps, or when the upstream already enforces its own login without Pocket ID.

## App has its own OIDC

Use when the upstream (Grafana, Gitea, Nextcloud, and so on) has a built-in OIDC / OAuth client, and you want Pocket ID as the IdP. Pocket-Caddy does not intercept HTTP - it only manages the Pocket ID client for you if you bootstrap.

![App OIDC with bootstrap and callback URL](/img/sites/auth-app-oidc.png)

### Fields

| Field | Description |
| --- | --- |
| **Auth mode** | **App has its own OIDC** |
| **Bootstrap Pocket ID OIDC client for this app** | When on (and no client is linked yet), save creates or updates a Pocket ID OIDC client for this hostname. The **client secret is shown once** - copy it into the app. |
| **OIDC callback URLs** | Redirect URIs registered on that client. Default suggestion is `https://<hostname>/oauth/callback`; add every callback the app requires. |
| **Allowed groups** | Optional Pocket ID groups allowed on the client. Empty = any authenticated Pocket ID user. |

If a Pocket ID client is already linked, the form shows that and lets you update **Allowed groups** without re-bootstrapping.

### Typical flow

1. Set **Auth mode** to **App has its own OIDC**.
2. Enable **Bootstrap** and confirm **OIDC callback URLs** match the app's docs.
3. Optionally set **Allowed groups**.
4. **Save**. Copy the one-time OIDC secret from the success dialog.
5. In the upstream app, paste issuer / client ID / secret / callbacks from Pocket ID.
6. **Apply** pending Caddy changes if shown (route itself may be unchanged; client lives in Pocket ID).

### Good to know

- Bootstrapping syncs display name and icon to the Pocket ID client when those are set on the site.
- Turning bootstrap off means you configure OIDC entirely in Pocket ID and the app; Pocket-Caddy still records `app_oidc` on the site meta.

## Forward auth via caddy-security + Pocket ID

Use when the upstream has **no** usable OIDC, or you want Caddy to require login before any request hits the app. Visitors hit Pocket ID through caddy-security; after login, Caddy proxies to the upstream. Combine with **Add forwarded identity headers** under Advanced so the app sees username / groups / email / name. For header-auth apps (Frigate, Homarr, and so on), add `Remote-User` → `{http.auth.user.username}` and `Remote-Groups` → `{http.auth.user.groups}`; ensure a Pocket ID group exists whose **name** is what the app checks (for example `admin`).

To verify what Caddy actually sends, enable **Header debug endpoint** under Advanced (forward auth only). Then open `https://<hostname>/.pocket-caddy/headers` while logged in — the path always runs through authorization. Turn it off when finished.

![Forward auth with OIDC client, protect mode, and path patterns](/img/sites/forward-auth.png)

### Fields

| Field | Description |
| --- | --- |
| **Auth mode** | **Forward auth via caddy-security + Pocket ID** |
| **OIDC client** | Existing Pocket ID client, or **Create new OIDC client**. Saving while enabling forward auth creates a client and wires caddy-security for this hostname when needed. |
| **Protect mode** | **All paths**, **Only matching paths** (include), or **All except matching paths** (exclude). |
| **Path patterns** | Shown for include/exclude. One prefix pattern per line (for example `/admin/*`). Unmatched paths are not gated the same way as matched ones. |
| **Allowed groups** | Restrict who may pass the Pocket ID client. Empty = any authenticated user. |

### Protect mode

| Mode | Behavior |
| --- | --- |
| **All paths** | Every path on the hostname goes through forward auth. |
| **Only matching paths** | Only listed prefixes require login (for example `/admin/*`). Other paths proxy without the gatekeeper. |
| **All except matching paths** | Everything requires login except listed prefixes (for example `/assets/*`, `/api/health`). |

### Typical flow

1. Confirm Caddy includes `caddy-security`.
2. Set **Auth mode** to forward auth.
3. Pick or create an **OIDC client**.
4. Choose **Protect mode** and **Path patterns** if needed.
5. Under **Advanced**, click **Add forwarded identity headers** if the app should receive identity headers.
6. Optionally set **Allowed groups**.
7. **Save**, then **Apply**.

When you first enable forward auth on a site that did not have it, the UI warns that save will create a Pocket ID OIDC client and wire caddy-security.

### Good to know

- Forward auth needs a working Pocket ID URL reachable from Caddy and from browsers. Pocket-Caddy supports Pocket ID v2 and v3 and detects the admin API.
- Pocket ID v3 rejects plain `http://` callback URLs except localhost. Use HTTPS, or set `ALLOW_INSECURE_CALLBACK_URLS=true` on Pocket ID.
- After NPM import, Authentik-mapped hosts may already be `forward_auth` but still need OIDC provisioning - finish under **Manage** or re-import with auto-provision.
- Never put forward auth in front of the Pocket ID hostname.

## Choosing a mode

| Situation | Prefer |
| --- | --- |
| Public site or app handles auth alone | `none` |
| App has native OIDC settings | `app_oidc` (+ bootstrap) |
| App has no OIDC; you want login at the edge | `forward_auth` |
| Only some paths need login | `forward_auth` + include/exclude |

## What happens next

- [Create or edit a site](/docs/sites/creating-a-site)
- [Import from NPM](/docs/sites/importing)
- [Settings](/docs/settings)
