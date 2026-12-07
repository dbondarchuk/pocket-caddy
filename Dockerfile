# syntax=docker/dockerfile:1

# Debian/glibc so optional native deps (rollup, lightningcss, oxide, better-sqlite3)
# match typical linux-x64-gnu prebuilds — Alpine/musl often misses them from mac lockfiles.
FROM node:22-bookworm-slim AS deps
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json* ./
COPY server/package.json ./server/
COPY web/package.json ./web/
COPY packages/eslint-config/package.json ./packages/eslint-config/
RUN npm install \
  && npm install --no-save \
    @rollup/rollup-linux-x64-gnu \
    lightningcss-linux-x64-gnu \
    @tailwindcss/oxide-linux-x64-gnu

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/server/node_modules ./server/node_modules
COPY --from=deps /app/web/node_modules ./web/node_modules
COPY . .
RUN npm run build -w web && npm run build -w server

FROM node:22-bookworm-slim AS runner
RUN apt-get update \
  && apt-get install -y --no-install-recommends tini wget \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system pocket \
  && useradd --system --gid pocket --home-dir /app --shell /usr/sbin/nologin pocket
WORKDIR /app

ENV NODE_ENV=production \
    APP_ADDR=:8080 \
    APP_DATA_DIR=/data \
    TZ=UTC

COPY --from=build /app/package.json ./
COPY --from=build /app/server/package.json ./server/
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/node_modules ./server/node_modules
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/migrations ./migrations

RUN mkdir -p /data && chown -R pocket:pocket /data /app
USER pocket
VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server/dist/index.js"]
