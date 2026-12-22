# Assessment 07 — Inventory Reservation Engine & Stateful Agentic Workflow

Branch: `feat/assessment-07-inventory-reservation`

## Overview

Assessment 07 implements atomic, idempotent inventory reservations (`RESERVED -> COMMITTED | RELEASED | EXPIRED`), immutable `stock_ledger` accounting, TTL expiry sweeps, and a bounded, checkpointed agentic order/restock resolution workflow gated by human-in-the-loop (HITL) approval.

## Reservation State Machine

```mermaid
stateDiagram-v2
  direction LR
  [*] --> RESERVED: reserve (idempotent)
  RESERVED --> COMMITTED: commit / deduct
  RESERVED --> RELEASED: manual release
  RESERVED --> EXPIRED: TTL expiry sweep
  COMMITTED --> [*]
  RELEASED --> [*]
  EXPIRED --> [*]
```

Invalid transitions (e.g., `COMMITTED -> RELEASED`, `RELEASED -> COMMITTED`, `EXPIRED -> COMMITTED`) return `409 INVALID_STATE_TRANSITION`.

## Concurrency Control & Idempotency

Implemented in both PostgreSQL ([reservationRepository.ts](../apps/api/src/db/reservationRepository.ts)) and the in-memory REST adapter ([reservations.service.ts](../apps/api/src/modules/reservations/reservations.service.ts)):

- **Last-unit double-checkout protection:** `reserveStockInDb` wraps the operation in a single transaction, acquires a row-level lock (`SELECT ... FROM product_variants WHERE id = $1 FOR UPDATE`), and executes a conditional update (`WHERE id = $2 AND version = $3 AND (stock_on_hand - stock_reserved) >= $1`). When two customers race for the final unit, strictly one succeeds (`201`) and the other receives `409 INSUFFICIENT_STOCK`.
- **Idempotency keys:** Required on `reserve`, `commit`, `release`, and `restock` (via body `idempotencyKey` or `Idempotency-Key` header). Replays return the original outcome with `idempotentReplay: true` without double-reserving or double-deducting.
- **Immutable ledger:** Every reservation, release, sale commit, expiry release, and restock appends a row to `stock_ledger` with a unique ledger idempotency key.
- **TTL Expiry Sweep:** `sweepExpiredReservationsInDb` / `POST /api/v1/reservations/sweep` safely expires overdue `RESERVED` holds and returns reserved quantity back to available stock. Running the sweep multiple times is a safe no-op.

### REST Endpoints (`/api/v1/reservations`)

- `POST /api/v1/reservations` — Reserve stock (`201` created, `200` replay, `409` insufficient stock)
- `GET /api/v1/reservations` — List holds (`?status=&skuId=`)
- `GET /api/v1/reservations/:id` — Reservation detail + `allowedNextStatuses`
- `POST /api/v1/reservations/:id/commit` — `RESERVED -> COMMITTED` (deducts on-hand & reserved)
- `POST /api/v1/reservations/:id/release` — `RESERVED -> RELEASED`
- `POST /api/v1/reservations/sweep` — Auto-release expired holds
- `POST /api/v1/reservations/restock` — Idempotent restock adjustment
- `GET /api/v1/reservations/ledger` — Immutable `stock_ledger` entries

## Stateful Agentic Resolution Workflow

Implemented under [apps/api/src/modules/workflows/](../apps/api/src/modules/workflows/workflow.engine.ts) and gated by `AGENT_WORKFLOW_ENABLED` (default `true`; when `false`, returns `503 AGENT_WORKFLOW_DISABLED` while all core inventory APIs remain unaffected).

```mermaid
flowchart LR
  INITIAL --> INSPECTING
  INSPECTING -->|"inspect_order / check_sku_stock"| CLASSIFYING
  INSPECTING -->|"missing record"| ESCALATED
  CLASSIFYING -->|"propose_restock / propose_refund"| AWAITING_APPROVAL
  CLASSIFYING -->|"unknown issue / maxSteps"| ESCALATED
  AWAITING_APPROVAL -->|"admin approve"| EXECUTING
  AWAITING_APPROVAL -->|"admin reject"| REJECTED
  EXECUTING -->|"execute_restock / execute_refund (idempotent)"| COMPLETED
  EXECUTING --> FAILED
```

Key guardrails:
- **Minimal allowlisted tools with Zod schemas** and **per-step tool permissions** (`STEP_ALLOWED_TOOLS`).
- **Bounded iterations (`maxSteps`)** escalating cleanly instead of looping indefinitely.
- **Checkpointing & safe resume** (`POST /api/v1/workflows/resolutions/:id/resume`).
- **HITL approval gate** (`POST /api/v1/workflows/resolutions/:id/approve`): requires `admin`, blocks self-approval (`SELF_APPROVAL_DENIED`), and passes deterministic `executionIdempotencyKey` into write tools.

## Running Verification

```bash
npm run typecheck
npm run build
npm run test:api
# PowerShell users: substitute npm.cmd
```
