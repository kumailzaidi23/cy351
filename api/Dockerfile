FROM node:22-bookworm-slim AS base

RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY prisma ./prisma
RUN npx prisma generate
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# One-shot image: Prisma CLI exists only here, never in the externally reachable API runtime.
FROM build AS migrate
CMD ["npx", "prisma", "migrate", "deploy"]

# Prune a copy of the built dependency tree; this avoids a second registry download.
FROM build AS prod-deps
RUN npm prune --omit=dev --omit=optional --no-audit --no-fund \
 && npm cache clean --force

FROM base AS runtime
ENV NODE_ENV=production PORT=4000
COPY package.json package-lock.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY prisma/schema.prisma ./prisma/schema.prisma
COPY docker-entrypoint.sh ./
EXPOSE 4000
CMD ["sh", "docker-entrypoint.sh"]
