# CEISH-ESPOCH - Production Dockerfile

FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci --no-audit --no-fund

COPY . .

RUN npm run build

FROM node:22-bookworm-slim AS production

ENV NODE_ENV=production
ENV PORT=3002

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci --omit=dev --no-audit --no-fund \
    && npm cache clean --force

COPY --from=builder --chown=node:node /app/dist ./dist
COPY --chown=node:node ["docs/Procesos Estandarizados de Trabajo.txt", "/app/docs/Procesos Estandarizados de Trabajo.txt"]

USER node

EXPOSE 3002

CMD ["node", "dist/main.js"]