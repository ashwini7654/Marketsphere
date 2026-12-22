# Assessment 09 — Docker Marketplace Environment

Branch: `feat/assessment-09-docker-environment`

## Architecture & Network Topology

```mermaid
flowchart TB
  User["Browser / Client"]

  subgraph frontend["frontend network (bridge)"]
    Web["web<br/>Next.js standalone (:3000)<br/>user: nextjs (1001)"]
    API["api<br/>Express + TS (:4000)<br/>user: nodeapi (1001)"]
  end

  subgraph backend["backend network (internal: true)"]
    Pricing["pricing-feed<br/>FastAPI (:8000)<br/>user: appuser (1001)"]
    Worker["expiry-worker (profile: worker)<br/>Node sweep loop<br/>user: node"]
    PG[("postgres:16-alpine<br/>volume: postgres_data")]
    Redis[("redis:7-alpine<br/>volume: redis_data")]
  end

  User --> Web
  User --> API
  Web -->|"REST / JSON"| API
  API --> Pricing
  API --> PG
  API --> Redis
  Pricing --> PG
  Pricing --> Redis
  Worker -->|"POST /api/v1/reservations/sweep"| API
```

- In `infra/docker-compose.yml` (local dev), `postgres`, `redis`, and `pricing-feed` bind strictly to `127.0.0.1` so they are never exposed on LAN interfaces.
- In `infra/docker-compose.prod.yml`, `ports: !reset []` removes **all** host port bindings from `postgres`, `redis`, and `pricing-feed`, keeps `backend` `internal: true`, enforces `read_only: true` with `tmpfs` mounts, and disables `ALLOW_LEGACY_HEADER_AUTH`.

## Multi-Stage Dockerfiles & Security

- [web.Dockerfile](../infra/docker/web.Dockerfile) — `node:22-alpine` deps -> Next.js `output: "standalone"` builder -> minimal runner as non-root `nextjs` (uid `1001`).
- [api.Dockerfile](../infra/docker/api.Dockerfile) — `node:22-alpine` deps -> TypeScript build -> `prod-deps` (`--omit=dev`) -> runner as non-root `nodeapi` (uid `1001`) including `dist/` and `db/` SQL migrations.
- [pricing-feed.Dockerfile](../infra/docker/pricing-feed.Dockerfile) — `python:3.13-slim` venv builder -> slim runner as non-root `appuser` (uid `1001`) using stdlib `urllib.request` health check.
- `.dockerignore` files at root, `apps/web/`, `apps/api/`, and `services/pricing-feed/` exclude `node_modules`, `.venv`, `.env`, `.next`, `dist`, tests, and caches.
- All containers declare `security_opt: ["no-new-privileges:true"]`, explicit `healthcheck` probes, `depends_on` with `condition: service_healthy`, and `deploy.resources.limits` CPU/memory caps.
- No secrets or real credentials are baked into any image; all configuration is interpolated from environment variables (`infra/.env.example`).

## Volumes & Persistence

- `postgres_data` -> `/var/lib/postgresql/data` (durable relational system of record)
- `redis_data` -> `/data` (AOF persistence enabled via `redis-server --appendonly yes`)

## Environment Variable Matrix

| Variable | Default (`infra/.env.example`) | Purpose |
| --- | --- | --- |
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | `marketsphere` / `marketsphere` / placeholder | PostgreSQL credentials |
| `REDIS_URL` | `redis://redis:6379/0` | Redis connection URL |
| `AUTH_JWT_SECRET` | placeholder | HS256 JWT signing secret (replace in prod) |
| `PAYMENT_WEBHOOK_SECRET` / `SHIPPING_WEBHOOK_SECRET` | placeholder | HMAC-SHA256 webhook secrets |
| `AI_ENABLED` / `AI_ASSISTANT_ENABLED` / `NEXT_PUBLIC_AI_ASSISTANT_ENABLED` | `true` | Feature flags for FastAPI, API, and Web AI features |
| `AI_PROVIDER` / `AI_MOCK_MODE` / `AI_FALLBACK_TO_MOCK` | `mock` / `true` / `true` | Deterministic mock default (no paid API key required) |
| `AI_MODEL` | `deterministic-mock-v1` | Active model identifier |
| `AI_BASE_URL` / `AI_API_KEY` | OpenAI URL / empty | External OpenAI-compatible provider config |
| `AGENT_WORKFLOW_ENABLED` | `true` | Toggle stateful agentic workflows |
| `VECTOR_STORE_MODE` | `portable_array` | `portable_array` or `pgvector` |
| `SWEEP_INTERVAL_SECONDS` | `60` | Reservation expiry worker sweep cadence |

## Common Commands

```bash
# Validate base & prod Compose syntax
docker compose -f infra/docker-compose.yml --env-file infra/.env.example config --quiet
docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml --env-file infra/.env.example config --quiet

# Start core local stack (deterministic mock AI mode, no external API keys)
docker compose -f infra/docker-compose.yml --env-file infra/.env.example up --build

# Start including the reservation expiry worker profile
docker compose -f infra/docker-compose.yml --env-file infra/.env.example --profile worker up --build

# Start with production override (postgres/redis/pricing-feed off host ports)
docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml --env-file infra/.env up --build -d

# Disable AI features cleanly while keeping all core commerce workflows running
AI_ENABLED=false AI_ASSISTANT_ENABLED=false NEXT_PUBLIC_AI_ASSISTANT_ENABLED=false AGENT_WORKFLOW_ENABLED=false \
  docker compose -f infra/docker-compose.yml --env-file infra/.env.example up --build

# Stop stack (add -v only if you want to wipe persistent volumes)
docker compose -f infra/docker-compose.yml down
```

## Notes on Host Verification

- Compose syntax was validated with **Docker Compose v5.4.0** (`config --quiet` exit code `0` for both base and base+prod override).
- Next.js `output: "standalone"` build was verified via `npm.cmd run build:web`.
- Live `docker build` / container startup smoke tests require starting the Docker Desktop Linux Engine daemon (not running on this workstation at verification time).
