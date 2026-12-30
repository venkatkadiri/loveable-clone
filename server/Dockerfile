# syntax=docker/dockerfile:1

FROM node:26-bookworm-slim AS deps
# Prefer IPv4 during dependency installation; falls back to IPv6 when needed.
ENV NODE_OPTIONS=--dns-result-order=ipv4first
RUN npm install -g pnpm@11.5.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY server/package.json ./server/package.json
RUN --mount=type=cache,id=lovable-pnpm-store,target=/root/.local/share/pnpm/store \
  pnpm install --frozen-lockfile
COPY server/prisma ./server/prisma
COPY server/prisma.config.ts ./server/prisma.config.ts
RUN cd server && DATABASE_URL=postgresql://prisma:prisma@localhost:5432/prisma pnpm exec prisma generate

FROM node:26-bookworm-slim AS runtime
# @temporalio/core-bridge ships glibc binaries (incompatible with Alpine/musl).
# ca-certificates and OpenSSL are required for outbound HTTPS and Prisma.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/server/node_modules ./server/node_modules
COPY --from=deps /app/server/generated ./server/generated

COPY package.json pnpm-workspace.yaml ./
COPY server/package.json server/tsconfig.json ./server/
COPY server/src ./server/src
COPY server/scripts ./server/scripts
COPY server/prisma ./server/prisma
COPY server/prisma.config.ts ./server/prisma.config.ts

RUN mkdir -p /app/data/sandbox /app/server/data/sandbox \
  && chown -R node:node /app/data /app/server/data

USER node
WORKDIR /app/server
EXPOSE 3000

CMD ["node", "--import", "tsx", "src/index.ts"]
