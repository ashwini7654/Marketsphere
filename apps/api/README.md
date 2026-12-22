# `apps/api`

Node.js, Express.js, and TypeScript modular REST API for MarketSphere.

## Endpoints (Step 0)

- `GET /health` — Process liveness check.
- `GET /ready` — Readiness check (placeholder dependency statuses until DB/Redis are wired).
- `GET /api/v1` — Basic API metadata and registered module boundaries.

All responses include an `X-Request-Id` header (incoming value is preserved if valid, otherwise a UUID v4 is generated).

## Commands

Run from repository root:

```bash
npm run dev:api
npm run build:api
npm run typecheck --workspace=apps/api
npm run test:api
```

## Module Layout

- `src/config/` — Typed environment configuration.
- `src/middleware/` — Request ID correlation, structured request logging, centralized error & 404 handling.
- `src/modules/health/` — Health & readiness routes/controller/service.
- `src/modules/{vendors,catalog,inventory,orders}/` — Domain boundary placeholders.
- `src/app.ts` — Express app factory.
- `src/server.ts` — HTTP server entrypoint with graceful shutdown.
