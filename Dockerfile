# syntax=docker/dockerfile:1

FROM node:22-alpine AS deps
RUN apk add --no-cache python3 make g++
WORKDIR /app
COPY package.json package-lock.json* ./
COPY server/package.json ./server/
COPY web/package.json ./web/
COPY packages/eslint-config/package.json ./packages/eslint-config/
# Alpine is musl — install linux-*-musl natives (mac lockfiles omit them).
RUN npm install \
  && npm install --no-save \
    @rollup/rollup-linux-x64-musl \
    lightningcss-linux-x64-musl \
    @tailwindcss/oxide-linux-x64-musl

FROM node:22-alpine AS build
RUN apk add --no-cache python3 make g++
WORKDIR /app
# npm workspaces hoist into the root node_modules
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/package-lock.json ./package-lock.json
COPY . .
RUN npm run build -w web && npm run build -w server

FROM node:22-alpine AS runner
# Fixed UID so host bind mounts (e.g. ./data:/data) can chown predictably.
RUN apk add --no-cache tini \
  && addgroup -S -g 1000 pocket \
  && adduser -S -u 1000 -G pocket pocket
WORKDIR /app

ENV NODE_ENV=production \
    APP_ADDR=:8080 \
    APP_DATA_DIR=/data \
    TZ=UTC

COPY --from=build /app/package.json ./
COPY --from=build /app/server/package.json ./server/
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/migrations ./migrations

# /data is the SQLite + backups dir. Bind-mount any host path over it
# (compose: ${DATA_DIR}:/data). VOLUME only documents the mount point.
RUN mkdir -p /data && chown -R pocket:pocket /data /app
USER pocket
VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server/dist/index.js"]
