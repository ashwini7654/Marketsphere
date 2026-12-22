# Infrastructure Placeholders

This directory contains Step 0 container and local orchestration placeholders for MarketSphere.

## Contents

- `.env.example` — Placeholder environment variables for Compose services (no real secrets).
- `docker-compose.yml` — Placeholder local stack (`postgres`, `redis`, `pricing-feed`, `api`, `web`).
- `docker/web.Dockerfile` — Next.js container image placeholder.
- `docker/api.Dockerfile` — Express API container image placeholder.
- `docker/pricing-feed.Dockerfile` — FastAPI service container image placeholder.

## Notes

- For Step 0, running services directly on the host (`npm run dev:*` and `uvicorn`) is the fastest path.
- Before using Compose in production-like environments, replace all placeholder secrets, pin base image digests, and configure persistent volumes, migrations, and TLS termination.
