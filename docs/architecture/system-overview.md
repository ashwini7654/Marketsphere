# System Overview

MarketSphere is a multi-vendor commerce, inventory, and order platform organized as a polyglot monorepo with clear service boundaries.

## Component Diagram

```mermaid
flowchart LR
  Web["apps/web<br/>Next.js App Router (TS, Tailwind, TanStack Query)"]
  API["apps/api<br/>Express.js REST API (TS)"]
  Pricing["services/pricing-feed<br/>FastAPI (Python 3, Pydantic)"]
  PG[("PostgreSQL (planned)")]
  Redis[("Redis (planned)")]

  Web -->|"REST / JSON"| API
  API -->|"Internal HTTP (planned)"| Pricing
  API -.-> PG
  API -.-> Redis
  Pricing -.-> PG
  Pricing -.-> Redis
```

## Module & Service Boundaries

### `apps/web`
- Owns storefront, vendor, and operator UI shells.
- Uses TanStack Query for server-state caching and requests through `apps/api`.
- Never connects directly to databases or internal services.

### `apps/api`
- Owns the public REST API contract, request ID propagation (`X-Request-Id`), error envelopes, and health/readiness endpoints.
- Planned domain modules (currently empty boundary folders):
  - `vendors` — onboarding, profiles, payouts metadata
  - `catalog` — products, SKUs, categories, media references
  - `inventory` — warehouse/vendor stock levels, reservations
  - `orders` — cart checkout, order state transitions, vendor splits

### `services/pricing-feed`
- Owns compute-heavy and Python-native capabilities:
  - `pricing` — price rules, promotions, margin checks
  - `commissions` — marketplace fee & vendor payout calculations
  - `feeds` — bulk CSV/JSON catalog and inventory ingestion & export
  - `recommendations` — product similarity and AI retrieval endpoints

## Cross-Cutting Conventions (Step 0)

- **Request Correlation:** `X-Request-Id` is read from incoming headers (or generated if missing) and echoed back on responses in both `apps/api` and `services/pricing-feed`.
- **Health vs. Readiness:**
  - `/health` verifies process liveness (must stay fast and dependency-free).
  - `/ready` verifies readiness to accept traffic (will check PostgreSQL, Redis, and upstream dependencies once wired).
- **Configuration:** All secrets and URLs are loaded via environment variables; only safe `.env.example` templates are committed.
