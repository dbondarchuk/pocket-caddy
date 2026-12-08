# syntax=docker/dockerfile:1.7-labs

FROM node:22-alpine AS base
RUN apk add --no-cache libc6-compat gcompat tzdata \
  && corepack enable \
  && corepack prepare yarn@1.22.19 --activate

FROM base AS deps
WORKDIR /app

COPY package.json yarn.lock ./
COPY patches ./patches

RUN yarn install --frozen-lockfile

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY ./ ./

RUN NODE_OPTIONS="--max-old-space-size=4096" yarn build

FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3003
ENV HOSTNAME=0.0.0.0

RUN apk add --no-cache curl
RUN addgroup --system --gid 1001 nodejs

COPY --from=builder /app ./

EXPOSE 3003

CMD ["yarn", "start"]
