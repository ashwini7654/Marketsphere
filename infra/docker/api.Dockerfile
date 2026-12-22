# Multi-stage production Dockerfile for apps/api (Express + TypeScript)
# Build context: repository root (..)

FROM node:22-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci --workspace=apps/api

FROM node:22-alpine AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY apps/api ./apps/api
COPY apps/web/package.json ./apps/web/package.json

RUN npm run build --workspace=apps/api

FROM node:22-alpine AS prod-deps
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci --omit=dev --workspace=apps/api

FROM node:22-alpine AS runner
WORKDIR /app/apps/api

ENV NODE_ENV=production
ENV PORT=4000

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 --ingroup nodejs nodeapi

COPY --from=prod-deps --chown=nodeapi:nodejs /app/node_modules /app/node_modules
COPY --from=builder --chown=nodeapi:nodejs /app/apps/api/package.json ./package.json
COPY --from=builder --chown=nodeapi:nodejs /app/apps/api/dist ./dist
COPY --from=builder --chown=nodeapi:nodejs /app/apps/api/db ./db

USER nodeapi
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.js"]
