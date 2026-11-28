# syntax=docker/dockerfile:1
#
# Image de Correcty : API Node.js + frontend React compilé, servis par le même processus.
# Construction en plusieurs étapes : l'image finale ne contient ni les sources,
# ni les outils de build, ni les dépendances de développement.

ARG NODE_VERSION=24

# --- 1. Dépendances complètes (pour compiler) -------------------------------
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
COPY extension/package.json extension/
RUN npm ci --no-audit --no-fund

# --- 2. Compilation du frontend et du serveur -------------------------------
FROM deps AS build
COPY server/ server/
COPY web/ web/
RUN npm run build -w web && npm run build -w server

# --- 3. Dépendances de production du serveur uniquement ---------------------
FROM node:${NODE_VERSION}-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
COPY extension/package.json extension/
RUN npm ci --omit=dev --workspace=server --no-audit --no-fund

# --- 4. Image finale ---------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    STATIC_DIR=/app/web/dist
WORKDIR /app

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --chown=root:root server/package.json ./server/package.json
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/web/dist ./web/dist

# Utilisateur non privilégié fourni par l'image officielle Node.
USER node
EXPOSE 3000

# Vivacité du processus uniquement (voir /api/live) : n'utilise que Node, aucun outil externe.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "server/dist/index.js"]
