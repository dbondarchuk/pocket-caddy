# Pocket-Caddy documentation

Product documentation for Pocket-Caddy, built with [Next.js](https://nextjs.org/) and [Nextra](https://nextra.site/).

## Scripts

From this directory:

```bash
yarn install
yarn dev
yarn build
yarn start
```

The dev server uses port `3003`.

From the monorepo root:

```bash
yarn docs
yarn docs:dev
```

## Docker (server)

Pull the published image (same tags as the app: `latest`, `main`, semver, `sha-…`):

```bash
# from repo root, or copy docs/docker-compose.yml onto the host
docker compose -f docs/docker-compose.yml pull
docker compose -f docs/docker-compose.yml up -d
```

Serves on port `3003` (override with `DOCS_PORT`). Tag override: `DOCS_TAG=main`.

Behind Caddy, proxy to the container and skip publishing the host port if you use a Docker network:

```yaml
# example snippet — join your reverse-proxy network instead of ports:
# networks: [proxy]
# expose: ["3003"]
```

Local image build (dev only): `docker build -t pocket-caddy-docs:local ./docs`.

## Content

- Guides live under `content/` and are served at `/docs/...`.
- Sidebar order is set in each folder’s `_meta.ts`.
- Images live in `public/img/...` and are referenced as `/img/...`.
- The marketing/landing homepage is `app/page.tsx` (via `components/home-page.tsx`).

`patches/nextra-theme-docs+4.6.1.patch` fixes a Nextra 4.6.1 bug where the docs layout drops its `children` prop before validating props, which otherwise crashes every guide page.
