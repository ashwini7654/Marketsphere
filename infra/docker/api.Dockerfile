# Placeholder Dockerfile for apps/api (Express + TypeScript)
# Step 0 template — add multi-stage dist-only runner image in a later phase.
FROM node:22-alpine AS base
WORKDIR /app

COPY package.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm install --workspace=apps/api

COPY apps/api ./apps/api
WORKDIR /app/apps/api
RUN npm run build

ENV PORT=4000
EXPOSE 4000

CMD ["node", "dist/server.js"]
