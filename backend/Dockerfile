# syntax=docker/dockerfile:1.7
# =============================================================================
# Food Commerce — backend (Next.js Route Handlers + Prisma 7)
#
#   target "runner"  → servidor da API (imagem final, enxuta, não-root)
#   target "migrate" → job one-shot: migrations + seed de referência (RBAC);
#                      também executa comandos de operação (npm run admin:create)
# =============================================================================
ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# --- dependências (camada cacheada pelo lockfile) -------------------------------
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# --- build: Prisma Client + bundle standalone -----------------------------------
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# --- migrations + seed + comandos de operação (one-shot) ------------------------
# Usa o código-fonte (tsx) porque o seed e os comandos reaproveitam a matriz RBAC,
# o hash de senha e os validadores da aplicação — uma única fonte de verdade.
FROM base AS migrate
ENV NODE_ENV=production \
    PRISMA_HIDE_UPDATE_MESSAGE=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json tsconfig.json prisma.config.ts ./
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node src ./src
COPY --chown=node:node scripts ./scripts
RUN npx prisma generate && chown -R node:node src/generated
USER node
CMD ["sh", "-c", "npx prisma migrate deploy && npx prisma db seed"]

# --- runtime ---------------------------------------------------------------------
FROM base AS runner
ENV NODE_ENV=production \
    PORT=4000 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
# Diretório das imagens enviadas (volume media_data). Criado aqui com dono "node"
# para que o volume nomeado herde a permissão na primeira montagem.
RUN mkdir -p /app/storage && chown node:node /app/storage
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
