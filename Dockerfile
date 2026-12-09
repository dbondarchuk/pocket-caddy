# syntax=docker/dockerfile:1

FROM node:22-alpine AS deps
RUN apk add --no-cache python3 make g++ \
  && corepack enable \
  && corepack prepare yarn@1.22.19 --activate
WORKDIR /app
COPY package.json yarn.lock ./
COPY server/package.json ./server/
COPY web/package.json ./web/
COPY mocks/package.json ./mocks/
COPY packages/eslint-config/package.json ./packages/eslint-config/
# BuildKit sets this to amd64 or arm64. npm packages say x64, not amd64.
ARG TARGETARCH
# Alpine is musl — install linux-*-musl natives (mac lockfiles omit them).
RUN set -eu; \
  case "$TARGETARCH" in \
    amd64) cpu=x64 ;; \
    arm64) cpu=arm64 ;; \
    *) echo "Unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
  esac; \
  yarn install --frozen-lockfile \
  && yarn add --ignore-workspace-root-check --no-lockfile \
    "@esbuild/linux-${cpu}" \
    "@rollup/rollup-linux-${cpu}-musl" \
    "lightningcss-linux-${cpu}-musl" \
    "@tailwindcss/oxide-linux-${cpu}-musl"

FROM node:22-alpine AS build
RUN apk add --no-cache python3 make g++ \
  && corepack enable \
  && corepack prepare yarn@1.22.19 --activate
WORKDIR /app
# yarn workspaces hoist into the root node_modules
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/yarn.lock ./yarn.lock
COPY . .
RUN yarn workspace @pocket-caddy/web build \
  && yarn workspace @pocket-caddy/server build \
  && mkdir -p /runtime/node_modules \
  && cp -a node_modules/better-sqlite3 node_modules/bindings node_modules/file-uri-to-path /runtime/node_modules/ \
  && rm -rf \
    /runtime/node_modules/better-sqlite3/deps \
    /runtime/node_modules/better-sqlite3/src \
    /runtime/node_modules/better-sqlite3/build/Release/obj \
    /runtime/node_modules/better-sqlite3/build/Release/obj.target \
    /runtime/node_modules/better-sqlite3/build/deps \
  && rm -f \
    /runtime/node_modules/better-sqlite3/build/Release/sqlite3.a \
    /runtime/node_modules/better-sqlite3/build/Release/test_extension.node \
    /runtime/node_modules/better-sqlite3/binding.gyp \
  && test -f /runtime/node_modules/better-sqlite3/build/Release/better_sqlite3.node

FROM node:22-alpine AS runner
# Base image already has user `node` (uid/gid 1000) — reuse it for bind mounts.
RUN apk add --no-cache tini
WORKDIR /app

ENV NODE_ENV=production \
    NODE_OPTIONS=--enable-source-maps \
    APP_ADDR=:8080 \
    APP_DATA_DIR=/data \
    TZ=UTC

# --chown on COPY so ownership is set in this layer. A later `chown -R /app`
# would copy every file into a second layer and roughly double the image.
COPY --chown=node:node --from=build /app/package.json ./
COPY --chown=node:node --from=build /app/server/package.json ./server/
COPY --chown=node:node --from=build /app/server/dist ./server/dist
COPY --chown=node:node --from=build /runtime/node_modules ./node_modules
COPY --chown=node:node --from=build /app/web/dist ./web/dist
COPY --chown=node:node --from=build /app/migrations ./migrations

# /data is the SQLite + backups dir. Bind-mount any host path over it
# (compose: ${DATA_DIR}:/data). VOLUME only documents the mount point.
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server/dist/index.js"]
