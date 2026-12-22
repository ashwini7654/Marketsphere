# Placeholder Dockerfile for apps/web (Next.js)
# Step 0 template — refine for standalone production output in a later phase.
FROM node:22-alpine AS base
WORKDIR /app

COPY package.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/api/package.json ./apps/api/package.json
RUN npm install --workspace=apps/web

COPY apps/web ./apps/web
WORKDIR /app/apps/web

ENV PORT=3000
EXPOSE 3000

CMD ["npm", "run", "dev"]
