# MarketSphere

MarketSphere is a multi-vendor commerce, inventory, and order platform structured as a monorepo.

- **Repository:** https://github.com/ashwini7654/Marketsphere
- **Current status:** Step 0 runnable scaffold (no full domain features yet)

## Monorepo Layout

```text
.
├── apps/
│   ├── web/                  # Next.js App Router, TypeScript, Tailwind CSS, TanStack Query
│   └── api/                  # Node.js, Express.js, TypeScript REST API
├── services/
│   └── pricing-feed/         # Python 3, FastAPI, Pydantic, pytest
├── infra/                    # Dockerfiles, Docker Compose placeholders, env template
├── docs/                     # Architecture notes, ADRs, assessment READMEs
├── .github/                  # PR template and CODEOWNERS placeholder
├── .env.example              # Safe root environment placeholder values
└── package.json              # npm workspaces for apps/*
```

## Architecture Overview

```text
  Browser
     │
     ▼
  apps/web (Next.js, :3000)
     │  REST / JSON (TanStack Query)
     ▼
  apps/api (Express + TS, :4000)
     │  ├── Vendors, catalog, inventory, orders (modular boundaries)
     │  ├── Health / readiness & X-Request-Id propagation
     │  └── Internal HTTP client (planned)
     ▼
  services/pricing-feed (FastAPI, :8000)
        ├── Pricing rules & dynamic price calculation
        ├── Marketplace commission calculations
        ├── Bulk catalog/inventory feed ingestion & export
        └── Recommendations / AI retrieval
```

See [docs/architecture/system-overview.md](docs/architecture/system-overview.md) and [docs/adr/](docs/adr/README.md) for more detail.

## Service Ownership Boundaries

| Path | Runtime / Stack | Owns | Does Not Own |
| --- | --- | --- | --- |
| `apps/web` | Next.js App Router, TS, Tailwind CSS, TanStack Query | Storefront, vendor/admin UI shells, client cache & server-state fetching | Direct database access, pricing math, order mutations outside `apps/api` |
| `apps/api` | Node.js, Express.js, TypeScript | Public REST API, request correlation (`X-Request-Id`), auth boundary, vendors, catalog, inventory, orders, orchestration | Bulk feed parsing, commission engine internals, vector/AI retrieval pipelines |
| `services/pricing-feed` | Python 3, FastAPI, Pydantic, pytest | Pricing evaluation, commissions, bulk feeds, recommendations / AI retrieval | User sessions, browser-facing auth, primary order state machine |
| `infra` | Docker, Docker Compose | Container definitions, local orchestration placeholders, infrastructure env templates | Application business logic or real secrets |
| `docs` | Markdown | System architecture, ADRs, assessment notes | Runtime code |

## Prerequisites

- **Node.js** `>= 20` and **npm** `>= 10`
- **Python** `>= 3.11` (3.13 tested)
- **Git**
- **Docker** (optional for Step 0; used with `infra/docker-compose.yml` placeholders)

## Getting Started

1. **Copy environment placeholders** (optional for Step 0 defaults):

   ```bash
   cp .env.example .env
   ```

2. **Install Node.js workspace dependencies** (`apps/web` and `apps/api`):

   ```bash
   npm install
   ```

3. **Set up the Python service** (`services/pricing-feed`):

   ```bash
   cd services/pricing-feed
   python -m venv .venv
   # Windows PowerShell: .venv\Scripts\Activate.ps1
   # macOS / Linux:      source .venv/bin/activate
   pip install -r requirements.txt
   cd ../..
   ```

## Running the Scaffold

Start each service in its own terminal:

```bash
# 1. Core API (http://localhost:4000)
npm run dev:api

# 2. Pricing & Feed Service (http://localhost:8000)
cd services/pricing-feed
uvicorn app.main:app --reload --port 8000

# 3. Web Frontend (http://localhost:3000)
npm run dev:web
```

### Health & Readiness Endpoints

- **API:** `GET http://localhost:4000/health`, `GET http://localhost:4000/ready`
- **Pricing & Feed:** `GET http://localhost:8000/health`, `GET http://localhost:8000/ready`, `GET http://localhost:8000/docs`

## Verification Commands

```bash
npm run typecheck
npm run build
npm run test:api

cd services/pricing-feed
pytest
```

## Notes

- All `.env.example` files contain safe placeholder values only. Do not commit real credentials.
- PowerShell users with script execution restricted can run `npm.cmd` instead of `npm`.
