# Assessment 15 – Marketplace Incident Simulation & RCAs

This assessment reproduces, verifies fixes for, and documents Root Cause Analyses (RCAs) for all 6 core MarketSphere marketplace incidents plus 2 AI/agentic operational resilience drills.

Automated suite: [incident-simulation.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/incident-simulation.test.mjs) (wired into `npm run test:api`).

## Root Cause Analyses (RCAs)

### INC-01 – Overselling (Last-Unit Race Condition)
- **Timeline / Trigger:** Two customers submit concurrent checkout requests for the final `1` available unit of `sku-arc-slv`.
- **Detection:** `stock_reserved` / `stock_on_hand` mismatch alerts, `409 INSUFFICIENT_STOCK` spikes in structured API logs (`X-Request-Id`), negative stock attempts blocked by DB `CHECK` constraints.
- **Root Cause:** Non-atomic read-then-write stock checks allow both concurrent transactions to observe `available = 1` before either decrements inventory.
- **Impact:** Confirmed orders exceeding physical stock, triggering forced cancellations, refunds, and seller penalties.
- **Remediation:** Transactional checkout ([checkoutRepository.ts](file:///E:/Assesment/04_Marketsphere/apps/api/src/db/checkoutRepository.ts)) acquires row-level locks (`SELECT ... FOR UPDATE`) / atomic conditional updates inside a single DB transaction before reserving stock.
- **Preventive Tests:** `INC-01` in [incident-simulation.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/incident-simulation.test.mjs) (strictly 1 succeeds, 1 receives `409 INSUFFICIENT_STOCK`) and [regression-edge-cases.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/regression-edge-cases.test.mjs).

### INC-02 – Stale Stock (Abandoned Cart Holds)
- **Timeline / Trigger:** A customer starts checkout, creates a reservation holding the remaining `2` units of `sku-arc-blk`, and abandons the session past TTL expiry.
- **Detection:** `marketsphere_queue_depth{queue="reservations_active"}` staying elevated alongside zero matching order commits; `idx_stock_reservations_active_expiry` sweep query counts.
- **Root Cause:** Without automated expiry sweeps, `RESERVED` holds remain locked indefinitely, making healthy SKUs appear out of stock.
- **Impact:** Lost conversion on in-demand SKUs and artificially depleted catalog availability.
- **Remediation:** `sweepExpiredReservationsInDb` (and `POST /api/v1/reservations/sweep` run by `expiry-worker` in Docker Compose) transitions expired `RESERVED` rows to `EXPIRED` and returns held quantity to available stock atomically.
- **Preventive Tests:** `INC-02` in [incident-simulation.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/incident-simulation.test.mjs) and [reservations.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/reservations.test.mjs).

### INC-03 – Payment / Order Mismatch (Duplicate Payment Webhooks)
- **Timeline / Trigger:** Payment provider retries delivery of `payment.succeeded` (`evt_inc03_cap_1`) for `ORD-1042` after a network timeout.
- **Detection:** Reconciliation drift between provider payout statements and internal payment records; `provider_event_id` lookup metrics.
- **Root Cause:** Webhook handlers without persistent event deduplication re-apply capture/order creation side effects on retry.
- **Impact:** Duplicate payment ledger rows, duplicate orders, or mismatched order totals.
- **Remediation:** Persistent `webhookEventStore` keyed by `providerEventId` plus HMAC-SHA256 verification and idempotency keys on payment intent creation. Replays return `200` with `idempotentReplay: true` without re-applying state changes.
- **Preventive Tests:** `INC-03 & INC-06` in [incident-simulation.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/incident-simulation.test.mjs) and [integrations.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/integrations.test.mjs).

### INC-04 – Slow Search (Unbounded Queries & Missing Indexes)
- **Timeline / Trigger:** Client sends `GET /api/v1/catalog/products?page=1&limit=500` or executes unindexed multi-column catalog filters.
- **Detection:** `HighApiLatencyAvg` alert (`> 800ms` avg for `5m` in [alerts.yml](file:///E:/Assesment/04_Marketsphere/infra/observability/alerts.yml)) and slow query logs.
- **Root Cause:** Unbounded page sizes exhaust memory/network bandwidth; missing composite indexes force sequential scans across `products`, `product_variants`, and `stock_reservations`.
- **Impact:** Elevated p95/p99 latency impacting storefront discovery and checkout throughput.
- **Remediation:**
  - Strict Zod bound in [pagination.ts](file:///E:/Assesment/04_Marketsphere/apps/api/src/lib/pagination.ts) (`limit` clamped to `1..100`, rejecting `limit=500` with `400`).
  - Versioned composite indexes in [0001_commerce_schema.sql](file:///E:/Assesment/04_Marketsphere/apps/api/db/migrations/0001_commerce_schema.sql): `idx_products_catalog_filter (status, category, seller_id)`, `idx_variants_product_price`, and `idx_stock_reservations_active_expiry`.
  - Recommended future scaling index for free-text catalog search: PostgreSQL `GIN` trigram (`pg_trgm`) or `tsvector` index on `(name, description)`.
- **Preventive Tests:** `INC-04` in [incident-simulation.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/incident-simulation.test.mjs) verifies `limit=500` returns `400`, bounded pagination works, and all 3 core indexes exist in `pg_indexes`.

### INC-05 – Failed / Forged Shipping Callback
- **Timeline / Trigger:** Shipping provider callback fails verification (tampered signature) or retries delivery of `shipment.delivered` (`evt_inc05_ship_retry`).
- **Detection:** Elevated `401 INVALID_WEBHOOK_SIGNATURE` responses in API logs and carrier retry backlogs.
- **Root Cause:** Accepting unsigned/unverified callbacks permits spoofed delivery updates; non-idempotent retries corrupt shipment timelines.
- **Impact:** Fraudulent "delivered" transitions or duplicate shipment milestone events.
- **Remediation:** Timing-safe HMAC-SHA256 verification on raw request body (`X-Shipping-Signature`) returning `401 INVALID_WEBHOOK_SIGNATURE` on mismatch, plus `providerEventId` deduplication (`idempotentReplay: true`) for valid retries.
- **Preventive Tests:** `INC-05` in [incident-simulation.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/incident-simulation.test.mjs).

### INC-06 – Duplicate / Over-Refund
- **Timeline / Trigger:** Duplicate refund webhook (`evt_inc06_ref_1` for `6000` cents) arrives twice, followed by a distinct refund event (`evt_inc06_ref_over`) requesting `5000` cents against a `4000` cent remaining balance.
- **Detection:** `409 REFUND_EXCEEDS_CAPTURED` error count spikes, payment reconciliation checks.
- **Root Cause:** Missing event deduplication or missing cumulative refundable-balance check allows refunds to exceed the captured payment total.
- **Impact:** Direct financial loss and negative settlement balances.
- **Remediation:** `providerEventId` replay check prevents duplicate refunds (`200 idempotentReplay: true`), and cumulative balance guard in [integrations.routes.ts](file:///E:/Assesment/04_Marketsphere/apps/api/src/modules/integrations/integrations.routes.ts#L120) blocks over-refunds with `409 REFUND_EXCEEDS_CAPTURED`.
- **Preventive Tests:** `INC-03 & INC-06` in [incident-simulation.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/incident-simulation.test.mjs).

## AI & Agentic Incident Drills

### INC-07 – AI Provider Outage / Timeout
- **Trigger:** External `openai_compatible` provider throws `PROVIDER_TIMEOUT (504)` continuously.
- **Detection:**
  - `marketsphere_ai_fallback_total` and `marketsphere_ai_requests_total{outcome="failed"}` counters on `GET /metrics`.
  - Prometheus alerts: `HighAIFallbackRate` (`> 15%` over `10m`), `AIErrorSpike` (`> 10%` over `5m`), `AICostBudgetBurnHigh` (`> $5/hr`).
  - Correlation IDs logged in `GET /api/v1/ai/requests` (metadata only, no raw prompts/secrets).
- **Root Cause:** Upstream LLM latency spike or provider outage exceeding `AI_TIMEOUT_MS` (`5000ms`).
- **Impact:** Degraded AI copy/summary generation if unmitigated; **zero impact** on core commerce APIs.
- **Containment:** Automatic degradation to `deterministic-mock-v1` when `AI_FALLBACK_TO_MOCK=true`; immediate blast-radius isolation via master kill switch `AI_ENABLED=false` (returns `503 AI_DISABLED` across AI/assistant/workflow/MCP routes).
- **Recovery:** Restore `AI_ENABLED=true`, verify upstream health, or roll back prompt/model version per [registry.json](file:///E:/Assesment/04_Marketsphere/docs/ai-artifacts/registry.json) (`rollbackTargetVersion`) and re-run `npm run eval:ai`.
- **Preventive Tests:** `INC-07` in [incident-simulation.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/incident-simulation.test.mjs).

### INC-08 – Unsafe / Runaway Tool Proposal
- **Trigger:** Admin invokes `trigger_refund_draft` without `explicitApproval: true`, customer attempts the same privileged write tool, and a resolution workflow is constrained to `maxSteps: 1`.
- **Detection:** `ToolCallDenialSpike` alert (`> 10` denied calls in `5m`), `GET /api/v1/mcp/audit` events carrying `correlationId`, and workflow status `ESCALATED` (`MAX_STEPS_EXCEEDED`).
- **Root Cause:** Misconfigured prompt, indirect prompt injection, or runaway agent retry loop attempting unauthorized or unbounded side effects.
- **Impact:** Blocked before any write occurs; zero unintended refunds or restocks.
- **Containment & Remediation:** Role allowlist (`403 FORBIDDEN`), explicit approval gate (`400 APPROVAL_REQUIRED`), mandatory idempotency key, safe-arg blocking, audit logging with correlation IDs, and bounded workflow `maxSteps` escalating cleanly to human review.
- **Preventive Tests:** `INC-08` in [incident-simulation.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/incident-simulation.test.mjs).

## Verification Commands

```powershell
npm.cmd run test:api
npm.cmd run eval:ai
npm.cmd run eval:harness
```
