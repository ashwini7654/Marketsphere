# Assessment 14 – Marketplace Deployment & AI Observability

This assessment adds production deployment configuration, environment separation templates, PostgreSQL backup/restore scripts, Prometheus metrics and alert rules, and master AI kill-switch controls for MarketSphere.

## Artifacts

| Artifact | Path | Purpose |
| --- | --- | --- |
| Reverse Proxy Config | [nginx.conf](file:///E:/Assesment/04_Marketsphere/infra/nginx/nginx.conf) | TLS termination, security headers, static caching, request-ID forwarding, private routing |
| Staging Env Template | [.env.staging.example](file:///E:/Assesment/04_Marketsphere/infra/.env.staging.example) | Staging-scoped safe placeholders only |
| Production Env Template | [.env.production.example](file:///E:/Assesment/04_Marketsphere/infra/.env.production.example) | Production-scoped safe placeholders only |
| Backup Script | [backup-postgres.sh](file:///E:/Assesment/04_Marketsphere/infra/scripts/backup-postgres.sh) | Timestamped `pg_dump`, SHA-256 checksum, retention rotation, `--dry-run` |
| Restore Script | [restore-postgres.sh](file:///E:/Assesment/04_Marketsphere/infra/scripts/restore-postgres.sh) | Checksum verification, archive TOC check, `--dry-run` |
| Prometheus Scrape Config | [prometheus.yml](file:///E:/Assesment/04_Marketsphere/infra/observability/prometheus.yml) | Scrapes `api:4000/metrics` and `pricing-feed:8000/health` internally |
| Alert Rules | [alerts.yml](file:///E:/Assesment/04_Marketsphere/infra/observability/alerts.yml) | Error, latency, AI fallback, cost budget, groundedness, denial & queue alerts |
| API Metrics Module | [metrics.ts](file:///E:/Assesment/04_Marketsphere/apps/api/src/observability/metrics.ts) | Zero-PII Prometheus exposition at `GET /metrics` |
| Automated Test Suite | [observability.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/observability.test.mjs) | Verifies `/health`, `/ready`, `/metrics`, zero leakage, and kill switches |

## Deployment Topology

```mermaid
flowchart LR
    Client["Browser / API Client (HTTPS :443)"] --> Nginx["Nginx Reverse Proxy\n(TLS 1.2/1.3 + Security Headers)"]
    Nginx -->|"/"| Web["apps/web\nNext.js (:3000)"]
    Nginx -->|"/api/"| API["apps/api\nExpress (:4000)"]
    Nginx -->|"/pricing/ (private CIDR only)"| Pricing["services/pricing-feed\nFastAPI (:8000)"]
    Nginx -->|"/metrics (private CIDR only)"| API
    Prom["Prometheus"] -->|"/metrics"| API
    API --> PG["PostgreSQL\n(private backend network)"]
    API --> Redis["Redis\n(private backend network)"]
    Pricing --> PG
    Pricing --> Redis
    Worker["expiry-worker"] -->|"POST /api/v1/reservations/sweep"| API
```

## Reverse Proxy & HTTPS Setup

[nginx.conf](file:///E:/Assesment/04_Marketsphere/infra/nginx/nginx.conf) enforces:
- HTTP (`:80`) → HTTPS (`:443`) redirect (`301`), with `/healthz` kept local for load-balancer probes.
- TLS 1.2 / 1.3 only, certificates mounted at runtime (`/etc/nginx/certs/fullchain.pem` and `privkey.pem`, never baked into images).
- Security headers: `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`.
- Request-ID forwarding: passes through `X-Request-Id` or generates `$request_id` and echoes it on responses and structured JSON access logs.
- Static asset caching: `Cache-Control: public, max-age=31536000, immutable` on `/_next/static/`.
- Clean routing with private isolation:
  - `/` → `web:3000`
  - `/api/` → `api:4000` (`proxy_buffering off` to preserve NDJSON streaming on `/api/v1/assistant/stream`)
  - `/pricing/` → `pricing-feed:8000` restricted to private RFC1918/loopback CIDRs (`deny all` publicly)
  - `/metrics` → `api:4000/metrics` restricted to private RFC1918/loopback CIDRs
  - PostgreSQL (`5432`) and Redis (`6379`) have **no** Nginx route and **no** host ports in [docker-compose.prod.yml](file:///E:/Assesment/04_Marketsphere/infra/docker-compose.prod.yml).

## Environment Separation

| Setting | Staging (`.env.staging.example`) | Production (`.env.production.example`) |
| --- | --- | --- |
| `APP_ENV` / `NODE_ENV` | `staging` / `production` | `production` / `production` |
| `ALLOW_LEGACY_HEADER_AUTH` | `false` | `false` |
| `ACCESS_TOKEN_TTL_SECONDS` | `900` (15m) | `600` (10m) |
| Rate limits (auth / checkout / AI / upload per min) | `30 / 60 / 40 / 20` | `20 / 30 / 30 / 15` |
| `AI_PROVIDER` / `AI_MOCK_MODE` | `mock` / `true` | `openai_compatible` / `false` (`AI_FALLBACK_TO_MOCK=true`) |
| `SWEEP_INTERVAL_SECONDS` | `60` | `30` |
| Secrets | CI/CD staging secret store | Vault / cloud secret manager (placeholders only in repo) |

## Private DB Access, Backup & Restore

- PostgreSQL and Redis sit solely on the internal `backend` Docker network (`internal: true`). Operators access them via bastion/VPN tunnel or `docker compose exec` — never public port forwarding.
- **Backup (with timestamped rotation + SHA-256 sidecar):**
  ```bash
  # Dry run validation
  ./infra/scripts/backup-postgres.sh --dry-run --out-dir ./backups/postgres --retain 14

  # Real backup (pass DATABASE_URL via env/secret manager, never CLI args)
  DATABASE_URL=postgresql://... ./infra/scripts/backup-postgres.sh --out-dir /var/backups/marketsphere --retain 14
  ```
- **Restore (checksum verification + archive TOC check before touching target DB):**
  ```bash
  # Dry run validation
  ./infra/scripts/restore-postgres.sh /var/backups/marketsphere/marketsphere_20261222T100000Z.dump --dry-run

  # Real restore
  DATABASE_URL=postgresql://... ./infra/scripts/restore-postgres.sh /var/backups/marketsphere/marketsphere_20261222T100000Z.dump
  ```

## Health, Readiness & Graceful Shutdown

- `GET /health` — liveness probe (`200`, returns service status and `requestId`).
- `GET /ready` — readiness probe (`200`, returns readiness status and `requestId`).
- Graceful shutdown ([server.ts](file:///E:/Assesment/04_Marketsphere/apps/api/src/server.ts)): handles both `SIGINT` and `SIGTERM`, logs structured JSON shutdown event, calls `server.close()` to stop accepting new connections while draining in-flight requests, then exits cleanly with code `0`.

## AI Observability Metrics (`GET /metrics`)

Prometheus text format (`text/plain; version=0.0.4; charset=utf-8`, `Cache-Control: no-store`). Labels are strictly low-cardinality and **never** contain prompts, user input, order IDs, emails, tokens, or secrets.

| Metric | Type | Description |
| --- | --- | --- |
| `marketsphere_http_requests_total` | counter | Total HTTP requests by `method`, `status_class` |
| `marketsphere_http_errors_total` | counter | Total HTTP `4xx`/`5xx` responses |
| `marketsphere_http_request_duration_ms` | histogram | Request latency buckets (`10`..`2500ms`, `+Inf`), `_sum`, `_count` |
| `marketsphere_ai_requests_total` | counter | AI requests by `outcome` (`success`/`fallback`/`failed`/`disabled`), `provider` |
| `marketsphere_ai_tokens_total` | counter | Estimated tokens by `direction` (`input`/`output`) |
| `marketsphere_ai_estimated_cost_usd_total` | counter | Estimated cumulative AI usage cost (USD) |
| `marketsphere_ai_fallback_total` | counter | Calls degraded to deterministic mock fallback |
| `marketsphere_ai_retrieval_quality_ratio` | gauge | Ratio of assistant responses grounded with citations |
| `marketsphere_tool_calls_total` | counter | MCP tool calls by `tool`, `access_mode`, `outcome` |
| `marketsphere_queue_depth` | gauge | Backlog depth for `hitl_pending_approvals` and `reservations_active` |
| `marketsphere_feature_flag_enabled` | gauge | Runtime state (`1`/`0`) of `AI_ENABLED`, `AI_ASSISTANT_ENABLED`, `AGENT_WORKFLOW_ENABLED` |

## Alert Thresholds

Defined in [alerts.yml](file:///E:/Assesment/04_Marketsphere/infra/observability/alerts.yml):

| Alert | Severity | Threshold | Window |
| --- | --- | --- | --- |
| `HighHttpErrorRate` | critical | `5xx` error rate > `5%` | `5m` |
| `HighApiLatencyAvg` | warning | Average API latency > `800ms` | `5m` |
| `HighAIFallbackRate` | warning | Fallback rate > `15%` | `10m` |
| `AIErrorSpike` | critical | AI failure rate > `10%` | `5m` |
| `AICostBudgetBurnHigh` | warning | Estimated spend > `$5/hour` | `5m` |
| `LowAIRetrievalGroundedness` | warning | Grounded citation ratio < `60%` | `15m` |
| `ToolCallDenialSpike` | warning | Denied MCP calls > `10` | `5m` |
| `ApprovalQueueBacklog` | warning | `hitl_pending_approvals` > `25` | `15m` |

## Feature-Flag Controls, Fallback & Rollback

| Flag | Default | Effect When `false` |
| --- | --- | --- |
| `AI_ENABLED` | `true` | Master kill switch — returns `503` on `/api/v1/ai/generate`, `/api/v1/assistant/stream`, `/api/v1/workflows/resolutions`, and `/api/v1/mcp/invoke` while core commerce routes keep running |
| `AI_ASSISTANT_ENABLED` | `true` | Disables AI generation and storefront/seller assistant only |
| `AGENT_WORKFLOW_ENABLED` | `true` | Disables stateful resolution workflows only |
| `AI_FALLBACK_TO_MOCK` | `true` | Automatically degrades failing external LLM calls to `deterministic-mock-v1` |

### Model / Prompt Rollback Procedure

1. Immediate mitigation: flip `AI_ENABLED=false` (or `AI_PROVIDER=mock`) via env/orchestrator to stop upstream spend or errors with zero impact on checkout/catalog.
2. Prompt rollback: update the active prompt pointer in [registry.json](file:///E:/Assesment/04_Marketsphere/docs/ai-artifacts/registry.json) back to its approved `rollbackTargetVersion` (e.g., `catalog-summary` `1.1.0` → `1.0.0`) and run `npm run eval:ai`.
3. Model rollback: revert `AI_MODEL` / image tag to the previous known-good GHCR digest and verify `/health`, `/ready`, and `/metrics` (`marketsphere_ai_fallback_total`, `marketsphere_ai_requests_total`).

## Verification

```powershell
# API build & tests (includes test/observability.test.mjs)
npm.cmd run test:api

# Compose validation (base + prod override)
docker compose -f infra/docker-compose.yml --env-file infra/.env.example config --quiet
docker compose -f infra/docker-compose.yml -f infra/docker-compose.prod.yml --env-file infra/.env.production.example config --quiet

# Backup & restore dry-run validation
bash -n infra/scripts/backup-postgres.sh infra/scripts/restore-postgres.sh
```
