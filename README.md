# MarketSphere

MarketSphere is a multi-vendor commerce, inventory, and order platform structured as a monorepo across Next.js, Express/TypeScript, and FastAPI/Python, covering all 15 mandatory assessments and AI & agentic engineering extensions from Project 04.

- **Repository:** https://github.com/ashwini7654/Marketsphere
- **Default branch:** `main` (includes all `feat/assessment-01` through `feat/assessment-15` work)

## Monorepo Layout

```text
.
├── apps/
│   ├── web/                  # Next.js App Router, TypeScript, Tailwind CSS, TanStack Query
│   └── api/                  # Node.js, Express.js, TypeScript REST API + PostgreSQL layer
├── services/
│   └── pricing-feed/         # Python 3, FastAPI, Pydantic, pytest
├── e2e/                      # Playwright E2E smoke suite and run instructions
├── infra/                    # Multi-stage Dockerfiles, Compose (dev/prod), Nginx, observability, backup scripts
├── scripts/                  # Deterministic AI artifact & golden evaluation harnesses
├── docs/                     # Architecture docs, ADRs, OpenAPI 3.1, Postman, MCP schemas, assessments 01–15
├── .github/                  # CODEOWNERS, PR template, CI & CD workflows
├── .env.example              # Safe root environment placeholder values
└── package.json              # npm workspaces for apps/*
```

## Architecture Overview

```text
  Browser
     │
     ▼
  apps/web (Next.js App Router, :3000)
     │  REST / JSON + Bearer JWT (TanStack Query)
     ▼
  apps/api (Express + TS, :4000)
     │  ├── Auth/JWT/RBAC, rate limits, CORS, Helmet, X-Request-Id
     │  ├── Catalog, sellers, cart, checkout, orders, promotions, returns, reviews, settlements
     │  ├── Inventory reservations (PostgreSQL via DATABASE_URL or in-memory fallback)
     │  ├── Integrations, webhooks, MCP tool layer, stateful agentic workflows, AI orchestrator
     │  └── Health / readiness probes (PostgreSQL, Redis, pricing-feed)
     ├── PostgreSQL (migrations & seed SQL in apps/api/db/)
     ├── Redis (TCP RESP client helper in apps/api/src/lib/redisClient.ts)
     ▼
  services/pricing-feed (FastAPI, :8000)
        ├── Promotion rules & commission calculations
        ├── Bulk catalog/inventory feed ingestion & export
        ├── Product recommendations & explainable fallbacks
        └── Knowledge pipeline & AI query/retrieval endpoints
```

See [docs/architecture/system-overview.md](docs/architecture/system-overview.md), [docs/api/openapi.json](docs/api/openapi.json), [docs/api/marketsphere.postman_collection.json](docs/api/marketsphere.postman_collection.json), and [docs/assessment/README.md](docs/assessment/README.md).

## Key Web Routes (`apps/web`)

| Route | Purpose |
| --- | --- |
| `/` | Storefront catalog discovery, search, category/price filters |
| `/products/[id]` | Product detail & SKU selection |
| `/cart`, `/checkout` | Cart management and Zod-validated checkout |
| `/orders`, `/orders/[id]` | Order history and fulfillment tracking |
| `/returns` | Return request submission & admin status transitions |
| `/promotions` | Active campaigns & server-side promo code validator |
| `/seller` | Seller catalog management |
| `/seller/inventory` | SKU stock & low-stock threshold management |
| `/seller/settlements` | Vendor payout statements & admin approval/payout actions |
| `/admin` | Marketplace overview, sellers, orders, and disputes |
| `/login` | JWT sign-in, active role session display, and sign-out |

All pages also include the optional streaming **AI Assistant** drawer (`NEXT_PUBLIC_AI_ASSISTANT_ENABLED`), which gracefully degrades without blocking core marketplace workflows.

## Prerequisites

- **Node.js** `>= 20` and **npm** `>= 10`
- **Python** `>= 3.11` (3.13 pinned in Docker/CI; see note below for Python 3.14)
- **Git**
- **Docker** (optional, for local/prod-like full stack via `infra/docker-compose.yml`)

## Getting Started

1. **Copy environment placeholders:**
   ```bash
   cp .env.example .env
   ```
   Configure `AUTH_JWT_SECRET` and `INTERNAL_SERVICE_TOKEN` with random values for non-ephemeral environments. Never commit `.env` or real secrets.

2. **Install Node.js workspace dependencies:**
   ```bash
   npm ci
   ```

3. **Set up the Python service (`services/pricing-feed`):**
   ```bash
   cd services/pricing-feed
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   cd ../..
   ```
   > **Note (Python 3.14):** `requirements.txt` pins `pydantic==2.10.6` for Python 3.13 CI/Docker parity. On Python 3.14+, install newer binary wheels (`fastapi>=0.115.12`, `pydantic>=2.12`, `pydantic-settings>=2.8.1`, `uvicorn>=0.34.0`, `pytest>=8.3.5`, `httpx>=0.28.1`).

4. **Database migrations & seed data (when `DATABASE_URL` points to PostgreSQL):**
   ```bash
   npm run db:migrate --workspace=apps/api
   npm run db:seed --workspace=apps/api
   ```

## Running Locally

```bash
# 1. Core API (http://localhost:4000)
npm run dev:api

# 2. Pricing & Feed Service (http://localhost:8000)
cd services/pricing-feed
.venv/bin/uvicorn app.main:app --reload --port 8000

# 3. Web Frontend (http://localhost:3000)
npm run dev:web
```

Or via Docker Compose:
```bash
docker compose -f infra/docker-compose.yml --env-file infra/.env.example up --build
```
Include `--profile worker` to run the authenticated `expiry-worker` reservation sweep loop.

### Health & Readiness Endpoints

- **API:** `GET http://localhost:4000/health`, `GET http://localhost:4000/ready`
  - `/ready` probes PostgreSQL, Redis, and `pricing-feed` when configured and returns `503 degraded` if any configured dependency is unreachable (`not_configured` when unset).
- **Pricing & Feed:** `GET http://localhost:8000/health`, `GET http://localhost:8000/ready`, `GET http://localhost:8000/docs`

## Verification & Evaluation Commands

```bash
npm run typecheck          # TypeScript checks (api + web)
npm run build              # Production builds (api + web)
npm run test:api           # Express, security, reservations, PGlite DB, docs, incident tests
npm run test:web           # Vitest + React Testing Library suite
npm run eval:ai            # AI artifact registry & fixture check
npm run eval:harness       # Golden AI evaluation harness (requires built api)

cd services/pricing-feed && .venv/bin/pytest -q
```

For Playwright E2E smoke tests, see [e2e/README.md](e2e/README.md).

## Mocked / Sandbox vs. Live Boundaries

Per assessment requirements, mocked or sandboxed components are documented explicitly:

- **Live / real:** Next.js frontend & API flows, JWT auth/RBAC/rate limiting, `INTERNAL_SERVICE_TOKEN` guard on reservation sweeps, `/ready` dependency probes, PostgreSQL migrations/seed/transactions (`SELECT ... FOR UPDATE` on `/api/v1/reservations` when `DATABASE_URL` is set), FastAPI pricing/commissions/feeds/recommendations/knowledge pipeline, deterministic AI evaluation gates, CI pipeline (`.github/workflows/ci.yml`).
- **In-memory fallback / partial wiring:** Outside `/api/v1/reservations` (which switches to PostgreSQL automatically when `DATABASE_URL` is set), other Express modules and `tokenStore` still default to in-memory stores for fast local/test execution. `redisClient.ts` provides a ready TCP RESP helper for wiring caching/revocation.
- **Sandboxed / placeholders:** Payment, shipping, email, and object storage adapters are deterministic sandboxes; AI defaults to `mock` provider unless `AI_PROVIDER=openai_compatible` and `AI_API_KEY` are supplied; `.github/workflows/cd.yml` staging/production deploy & rollback steps are placeholders awaiting a target cloud orchestrator.
