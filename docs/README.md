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

## Docker

```bash
docker compose -f docs/docker-compose.yml up --build -d
```

Serves the production build on port `3003` (override with `DOCS_PORT`).

CI publishes `ghcr.io/<owner>/<repo>-docs` (same tags as the app image). Pull that image instead of building locally when you want the released docs site.

## Content

- Guides live under `content/` and are served at `/docs/...`.
- Sidebar order is set in each folder’s `_meta.ts`.
- Images live in `public/img/...` and are referenced as `/img/...`.
- The marketing/landing homepage is `app/page.tsx` (via `components/home-page.tsx`).

`patches/nextra-theme-docs+4.6.1.patch` fixes a Nextra 4.6.1 bug where the docs layout drops its `children` prop before validating props, which otherwise crashes every guide page.
