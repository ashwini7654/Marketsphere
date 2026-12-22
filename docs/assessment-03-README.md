# Assessment 03 — Commerce Database Model & AI-Ready Retrieval

Branch: `feat/assessment-03-commerce-database`

## Query Layer Choice: Parameterized `pg` + Versioned SQL Migrations

We selected **parameterized `pg` (`node-postgres`) with versioned raw SQL migrations** (`apps/api/db/migrations/*.sql`) instead of a heavy ORM so that PostgreSQL remains the explicit system of record with full control over:

- Domain `CHECK` constraints (non-negative prices/stock, `stock_reserved <= stock_on_hand`, valid workflow states, discount windows).
- Idempotency `UNIQUE` constraints (`orders.idempotency_key`, `payments.idempotency_key`, `stock_reservations.idempotency_key`, `stock_ledger.idempotency_key`, `returns.idempotency_key`).
- Partial and composite indexes for catalog filtering, low-stock alerts, active reservation expiry, and isolated AI chunk lookup.
- Explicit `BEGIN` / `COMMIT` / `ROLLBACK` transactions with sorted `SELECT ... FOR UPDATE` row locks.
- Optional native `pgvector` HNSW indexing (`optional/0003_pgvector_extension.sql`).

Automated tests execute the exact SQL migrations against **embedded PostgreSQL (`@electric-sql/pglite`)** so constraints, rollbacks, and retrieval SQL are verified without requiring an external daemon.

## Entity-Relationship Diagram

```mermaid
erDiagram
  sellers ||--o{ warehouses : operates
  sellers ||--o{ products : owns
  sellers ||--o{ product_variants : owns
  sellers ||--o{ settlements : receives
  sellers ||--o{ ai_documents : scopes

  products ||--o{ product_variants : has
  product_variants ||--o{ stock_ledger : records
  product_variants ||--o{ stock_reservations : holds
  warehouses ||--o{ stock_ledger : locates

  discounts ||--o{ carts : applies_to
  discounts ||--o{ orders : applies_to
  carts ||--o{ cart_items : contains
  product_variants ||--o{ cart_items : referenced_in

  orders ||--o{ order_line_items : contains
  orders ||--o{ payments : settled_by
  orders ||--o{ returns : may_have
  order_line_items ||--o{ returns : returned_in
  product_variants ||--o{ order_line_items : ordered_as

  ai_documents ||--o{ ai_document_chunks : split_into
```

## Migrations & Deterministic Seed

- [0001_commerce_schema.sql](../apps/api/db/migrations/0001_commerce_schema.sql) — `sellers`, `warehouses`, `products`, `product_variants`, `stock_ledger`, `stock_reservations`, `discounts`, `carts`, `cart_items`, `orders`, `order_line_items`, `payments`, `returns`, `settlements`.
- [0002_ai_document_store.sql](../apps/api/db/migrations/0002_ai_document_store.sql) — `ai_documents` and `ai_document_chunks` with `embedding_vector DOUBLE PRECISION[]` (portable PostgreSQL fallback), `embedding_version`, `tenant_id`, `seller_id`, `role_scope`, `access_scope`, `source_ref`, `content_hash`, `retention_until`, `deleted_at`, and `revoked_at`.
- [optional/0003_pgvector_extension.sql](../apps/api/db/migrations/optional/0003_pgvector_extension.sql) — Adds native `embedding vector(16)` column and `HNSW` cosine index on production PostgreSQL deployments with `pgvector` installed.
- [001_seed.sql](../apps/api/db/seed/001_seed.sql) — Deterministic, non-PII seed data (`ON CONFLICT DO NOTHING`, safe to run repeatedly).

### Running Against PostgreSQL

```bash
export DATABASE_URL=postgresql://marketsphere:marketsphere_local_only@localhost:5432/marketsphere
npm run db:migrate --workspace=apps/api
npm run db:seed --workspace=apps/api

# Optional when pgvector extension is installed on the host DB:
psql "$DATABASE_URL" -f apps/api/db/migrations/optional/0003_pgvector_extension.sql
```

## Concurrency Control & Transaction Boundaries

Multi-step checkout (`apps/api/src/db/checkoutRepository.ts`) runs inside a single PostgreSQL transaction:

1. **Idempotency Replay:** Checks `orders.idempotency_key` first. Replaying a committed key returns the existing order without deducting stock or creating duplicate ledger/payment rows.
2. **Deadlock-Free Pessimistic Locking:** Line items are sorted by `variant_id` before executing `SELECT ... FROM product_variants WHERE id = $1 FOR UPDATE`.
3. **Optimistic Version Guard:** Updates also check `AND version = $3` and increment `version = version + 1`.
4. **Atomic Reservation, Sale & Ledger:** Inserts `stock_reservations` (`active`), transitions to `committed`, updates `stock_on_hand`/`stock_reserved`, writes immutable `stock_ledger` entries, applies `discounts` under `FOR UPDATE`, and creates `orders`, `order_line_items`, and `payments`.
5. **Rollback Safety:** Any error (insufficient stock, invalid discount, or mid-flight failure) executes `ROLLBACK`, leaving stock, versions, reservations, and ledger completely unchanged.

## AI-Ready Data Model & Retrieval Isolation

Implemented in [aiRetrieval.ts](../apps/api/src/db/aiRetrieval.ts):

- **Ingestion & Change-Detection Re-indexing:** Computes `sha256` `content_hash` over title + content. If `content_hash`, `embedding_version`, and `deleted_at IS NULL` match, re-embedding is skipped. Otherwise, the document row is updated and old chunks are replaced inside a single transaction.
- **Chunking & Embeddings:** Overlapping text chunker (`chunkText`) + mockable `EmbeddingProvider` interface (`DeterministicEmbeddingProvider` produces L2-normalized 16-d vectors for deterministic local tests).
- **Strict SQL Isolation:** `retrieveIsolatedChunks` applies all security predicates **inside SQL `WHERE` clauses before similarity ranking**:
  - `c.tenant_id = $1 AND d.tenant_id = $1`
  - `c.embedding_version = $2`
  - `c.role_scope = ANY($3::text[])`
  - `c.access_scope` whitelist per role (`customer` -> `public|tenant`; `seller` -> `public|tenant|seller_only` scoped to `seller_id IS NULL OR seller_id = $sellerId`; `admin` -> full tenant)
  - `c.deleted_at IS NULL AND c.revoked_at IS NULL AND d.deleted_at IS NULL AND d.revoked_at IS NULL`
  - `(c.retention_until IS NULL OR c.retention_until > NOW())` (and same on `d`)
- **Soft-Delete & Revocation:** `softDeleteDocument` and `revokeDocument` stamp both `ai_documents` and `ai_document_chunks` atomically so documents stop appearing in retrieval immediately.

## Fallback Strategy When `pgvector` Is Unavailable

Because `@electric-sql/pglite@0.6.4` does not bundle the native `pgvector` extension, `0002_ai_document_store.sql` stores L2-normalized `DOUBLE PRECISION[]` arrays and ranks strictly pre-filtered candidates using exact cosine similarity. In production PostgreSQL with `pgvector`, apply `optional/0003_pgvector_extension.sql` to enable approximate nearest-neighbor search via `HNSW` (`vector_cosine_ops`).

## Running Verification

```bash
npm run typecheck
npm run build
npm run test:api
# PowerShell users: substitute npm.cmd
```
