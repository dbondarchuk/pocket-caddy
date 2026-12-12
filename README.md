# Pocket-Caddy

Self-hosted control plane for **Caddy**: manage reverse-proxy sites, TLS (including DNS-01), DNS provider credentials, and **Pocket ID** auth — over Caddy Remote Admin mTLS.

![Pocket-Caddy dashboard](docs/public/img/landing/dashboard.png)

## What you get

- **Sites** — create, edit, import; host → upstream reverse proxies with optional forward auth
- **TLS** — ACME email + DNS-01 via configured providers (Cloudflare, Porkbun, Route53, DigitalOcean, Gandi, …)
- **Auth** — plain proxy, app OIDC, or **forward auth** with caddy-security + Pocket ID v2 or v3 (path include/exclude, root redirect, Authentik-style claim headers)
- **Certs & config** — inspect served certificates; view/apply Caddy config snapshots
- **Backups** — SQLite snapshots under the data directory

```text
Browser → Pocket-Caddy (:8080) → Caddy Remote Admin (mTLS)
                               → Pocket ID (API / OIDC)
```

Product guides (with screenshots) live in the Nextra docs app — see [https://pocketcaddy.bondarchuk.me](https://pocketcaddy.bondarchuk.me/)

## Stack

| Piece  | Tech                               |
| ------ | ---------------------------------- |
| API    | Fastify + TypeScript               |
| UI     | React + Vite + Tailwind            |
| Data   | SQLite (`APP_DATA_DIR`)            |
| Docs   | Next.js + Nextra (`docs/`)         |
| Deploy | Single Docker image / Node process |

## Requirements

**Pocket-Caddy host:** Docker (recommended) or Node.js 20+, persistent volume for `/data`.

**Caddy host:** Remote Admin (experimental) plus a custom build:

```bash
xcaddy build \
  --with github.com/greenpau/caddy-security \
  --with github.com/caddy-dns/porkbun
  # add other dns providers you use, e.g. github.com/caddy-dns/cloudflare
```

Target for docs/testing: **Caddy 2.9.x** (Remote Admin fields can change).

**PocketID host:** PocketID instance with API key configured. PocketCaddy helps you to bootstrap https proxy host if you are starting from fresh instance.

## Quick start (Docker)

Image: `ghcr.io/dbondarchuk/pocket-caddy` (tags: `latest`, `main`, semver, `sha-…`). Each tag is a manifest for `linux/amd64` and `linux/arm64`; `docker pull` and Compose pick the one that matches the machine.

```bash
cp .env.example .env
# set POCKET_CADDY_SECRET_KEY to a long random value

# Optional: host folder for SQLite + backups (default ./data)
# export DATA_DIR=/mnt/storage/pocket-caddy
# mkdir -p "$DATA_DIR" && chown 1000:1000 "$DATA_DIR"

docker compose pull
docker compose up -d
```

Open [http://localhost:8080](http://localhost:8080) and complete Setup.

`VOLUME ["/data"]` in the image is just the mount point — compose bind-mounts `${DATA_DIR:-./data}` over it. The process runs as the image `node` user (UID/GID **1000**), so `chown 1000:1000` the host folder if needed.

To build locally instead of pulling GHCR: `docker compose -f docker-compose.yml -f docker-compose.build.yml up --build -d` (or `docker build -t pocket-caddy:local .`).

### Environment

| Variable                                                   | Purpose                                     |
| ---------------------------------------------------------- | ------------------------------------------- |
| `APP_ADDR`                                                 | Listen address (default `:8080`)            |
| `APP_DATA_DIR`                                             | SQLite + backups (default `/data`)          |
| `POCKET_CADDY_SECRET_KEY`                                  | Encrypts secrets at rest (min 16 chars)     |
| `POCKET_CADDY_DOMAIN`                                      | Public URL of Pocket-Caddy (OIDC callbacks) |
| `CADDY_ADMIN_URL` / `CADDY_CLIENT_CERT` / `CADDY_CLIENT_KEY` / `CADDY_CA_CERT` | mTLS PEMs or paths (seed only)              |
| `POCKET_ID_URL` / `POCKET_ID_API_KEY`                      | Initial Pocket ID (seed only)               |
| `POCKET_CADDY_AUTH_ENABLED` / `POCKET_CADDY_AUTH_GROUP`    | Initial app auth policy (seed only)         |
| `ACME_EMAIL`                                               | Let’s Encrypt contact (seed only)           |
| `SETUP_ALLOWED_CIDRS`                                      | CIDRs allowed during anonymous setup        |
| `SETUP_SECRET`                                             | Optional one-time setup secret              |

Env values **seed SQLite only when a key was never saved**. UI-saved settings are not overwritten on restart.

## Onboarding

1. **Caddy** — paste existing mTLS credentials, or generate bootstrap JSON + client cert for a clean install (you apply config on the Caddy host; no SSH/agent).
2. **Pocket ID** — connect an existing instance, or provision a reverse proxy for a new install. Do **not** put forward-auth in front of Pocket ID itself.
3. **App auth** — optionally create a Pocket ID OIDC client named `Pocket-Caddy`, test login, then enable auth (fail-closed).

Pocket-Caddy talks to **Pocket ID v3 and v2** with the same URL and API key. It detects the admin API: v3 uses `/api/admin` and JSON merge-patch updates; v2 keeps `/api/oidc/clients` and `/api/user-groups`. Sign-in paths (`/.well-known/openid-configuration`, `/api/oidc/token`) are unchanged. On v3, plain `http://` callback URLs are refused except for localhost, unless that Pocket ID has `ALLOW_INSECURE_CALLBACK_URLS=true`. The UI follows the Pocket ID v3 Mono theme.

![Setup wizard](docs/public/img/getting-started/onboarding-welcome.png)

Step-by-step: [Getting started](docs/content/getting-started/index.md) (or `yarn docs:dev` → `/docs/getting-started`).

### Switch from IP to a public domain

If you finished setup on a LAN IP and later want HTTPS on a DNS name:

1. Point DNS at your Caddy host.
2. Settings → **Public domain** → enter hostname + upstream (where Caddy reaches Pocket-Caddy).
3. **Switch to public domain** creates/updates the `pocketcaddy_proxy` Caddy site, saves `https://<hostname>` as the public URL, and **adds** the public OIDC callback (existing IP/local callbacks stay registered; launch URL moves to the public domain).
4. Open the new URL, **Test Pocket ID login**, then re-enable auth if it was on.

## Sites & auth modes

![Sites list](docs/public/img/sites/sites-list.png)

| Mode           | Behavior                                                                               |
| -------------- | -------------------------------------------------------------------------------------- |
| `none`         | Plain reverse proxy                                                                    |
| `app_oidc`     | Upstream has its own OIDC; optionally bootstrap a Pocket ID client (secret shown once) |
| `forward_auth` | caddy-security + Pocket ID; protect all / include / exclude paths (e.g. `/api/*`)      |

**Advanced (per site):** root redirect (`/` → path), custom upstream headers, forwarded identity preset (`X-Forwarded-User` ← Pocket ID username, `X-Forwarded-Groups` ← Pocket ID group names, plus email/name). NPM import still detects Authentik (`X-authentik-*` / outpost) and maps those hosts to forward auth with the forwarded headers.

**DNS:** save a provider in the UI to encrypt credentials and **apply** it into Caddy’s ACME DNS challenge config.

## Security

- Secrets encrypted at rest; never returned to the UI (except one-time OIDC client secret on create).
- Caddy Admin API is never proxied through Pocket-Caddy.
- Auth enabled + unverified OIDC refuses normal operation; no anonymous fallback if Pocket ID is down.
- Anonymous setup limited to private networks unless `SETUP_SECRET` is set.

## Development

```bash
cp .env.example .env
yarn install
yarn dev          # API :8080 + Vite :5173
```

Use [http://localhost:5173](http://localhost:5173) for UI hot reload. In development, `:8080` redirects `/` to Vite so you don’t hit a stale `web/dist`.

### Local mocks (no real Caddy / Pocket ID)

Separate workspace app `@pocket-caddy/mocks` with its **own SQLite files** (not Pocket-Caddy’s DB):

```bash
yarn mocks        # Caddy https://localhost:20221 + Pocket ID http://127.0.0.1:9090
yarn dev:mocks    # mocks + API + Vite together
yarn mocks:reset  # delete mocks/data/*.db (re-seed on next start)
```

| Mock        | Default                                                | Persistence                                          |
| ----------- | ------------------------------------------------------ | ---------------------------------------------------- |
| Caddy Admin | `https://localhost:20221`                              | `mocks/data/caddy.db` + mTLS under `mocks/data/tls/` |
| Pocket ID   | `http://127.0.0.1:9090` (`dev-mock-key`, v3 admin API) | `mocks/data/pocketid.db`                             |

Set `MOCK_POCKETID_API=v2` before `yarn mocks` to serve the v2 admin paths instead.

On start, `mocks/data/env.snippet` is written for `.env` / Setup. See [`mocks/README.md`](mocks/README.md).

Auth login against a full OIDC IdP is not mocked — keep `POCKET_CADDY_AUTH_ENABLED=false` for UI/site flows.

### Docs site

```bash
yarn docs:install   # once
yarn docs:dev       # http://localhost:3003
```

Docker (server): `docker compose -f docs/docker-compose.yml up -d` → `ghcr.io/dbondarchuk/pocket-caddy-docs`.

```bash
yarn test
yarn build
yarn lint
yarn lint:fix
yarn format
```

Workspaces: `server`, `web`, `mocks`, `packages/eslint-config` (Prettier + ESLint, including blank-line / padding rule). Docs install separately under `docs/` (own lockfile) but is included in root `yarn lint`.

CI (`.github/workflows/docker-publish.yml`) runs lint, tests, and app build with Yarn, then publishes `ghcr.io/<owner>/<repo>` and `ghcr.io/<owner>/<repo>-docs` on pushes/tags (PRs build only).

## Backup / restore

- Settings → Create backup → `$APP_DATA_DIR/backups`
- Or copy `pocket-caddy.db` (stop writes first / use the backup API)

## Known limitations

- Caddy Remote Admin is **experimental**.
- Certificate view inspects **served** certs (TLS handshake + automation), not a full internal storage inventory.
- Forward auth needs a Caddy build with `caddy-security`.
- Module detection depends on Admin API `/modules` (status may be `unknown`).

## License

MIT
