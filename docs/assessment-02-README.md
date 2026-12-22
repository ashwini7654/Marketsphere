# Assessment 02 — Commerce Backend APIs & AI Orchestration

Branch: `feat/assessment-02-commerce-apis`

## Overview

Assessment 02 expands `apps/api` into a modular, versioned (`/api/v1/...`) commerce backend with strict Zod input validation, explicit state-transition guards, consistent pagination/filtering/error envelopes, header-based role/vendor authorization boundaries, and a provider-agnostic LLM orchestration layer with versioned prompt templates, retries, timeouts, fallback, and metadata-only audit logging.

## Cross-Cutting Conventions

- **Request Correlation:** Every request reads or generates `X-Request-Id` and echoes it on responses and JSON bodies (including AI audit logs via `correlationId`).
- **Pagination:** Collection endpoints return `{ items, total, pagination: { page, limit, total, totalPages, hasNext, hasPrev }, requestId }`.
- **Error Envelope:** `{ error: { code, message, fieldErrors? }, requestId }` — never exposes stack traces, raw provider responses, or secrets.
- **Role / Boundary Headers (Assessment 02 adapter):**
  - `x-actor-role`: `customer` | `seller` | `admin`
  - `x-vendor-id`: vendor identifier for seller-scoped ownership checks
  - `x-user-id`: customer identifier for cart/review ownership
  - `x-cart-id`: optional anonymous cart key
  - In production, replace `actorContextMiddleware` (`src/middleware/auth.ts`) with verified JWT / session authentication.

## API Routes (`/api/v1`)

| Domain | Routes | Notes |
| --- | --- | --- |
| Sellers & Onboarding | `GET /sellers`, `GET /sellers/:id`, `POST /sellers/onboard`, `PATCH /sellers/:id/status` | Paginated; status updates require `admin` |
| Vendors (legacy) | `GET /vendors` | Kept compatible with Assessment 01 UI |
| Catalog & SKUs | `GET /catalog/categories`, `GET /catalog/products`, `GET /catalog/products/:id`, `POST /catalog/products/:id/skus`, `PATCH /catalog/products/:id/skus/:skuId` | Filtering (`q`, `category`, `vendorId`, `minPrice`, `maxPrice`, `sort`), pagination; SKU writes require owning `seller` or `admin` |
| Cart | `GET /cart`, `POST /cart/items`, `PATCH /cart/items/:skuId`, `DELETE /cart/items/:skuId`, `POST /cart/promo`, `DELETE /cart/promo`, `DELETE /cart` | Server-computed totals and stock checks |
| Checkout | `POST /checkout/preview`, `POST /checkout` | Authoritative server pricing, atomic stock decrement, promo usage increment, cart clear |
| Orders | `GET /orders`, `GET /orders/:id`, `POST /orders`, `PATCH /orders/:id/status` | Pagination & filters (`q`, `status`, `vendorId`); restocks on cancel |
| Promotions | `GET /promotions`, `POST /promotions`, `POST /promotions/validate`, `PATCH /promotions/:id` | Create/update require `admin` |
| Returns & Refunds | `GET /returns`, `GET /returns/:id`, `POST /returns`, `PATCH /returns/:id/status` | Eligible only for `delivered` orders; refund restocks when enabled; status updates require `admin` |
| Reviews | `GET /reviews`, `POST /reviews`, `DELETE /reviews/:id` | Verified purchase check, updates product average rating, delete requires author or `admin` |
| Settlements | `GET /settlements`, `GET /settlements/:id`, `POST /settlements/generate`, `PATCH /settlements/:id/status` | Sellers scoped to own vendor; generate/status require `admin`; accounts for commission + refunded returns |
| Seller Portal (Assessment 01) | `GET/POST /seller/products`, `PUT /seller/products/:id`, `GET /seller/inventory`, `PATCH /seller/inventory/:skuId` | Maintained for storefront UI compatibility |
| Admin | `GET /admin/overview` | Marketplace KPI summary |
| Assistant (streaming) | `GET /assistant/status`, `POST /assistant/stream`, `POST /assistant/feedback` | Assessment 01 grounded NDJSON streaming |
| AI Orchestration | `GET /ai/templates`, `GET /ai/requests` (`admin`), `POST /ai/generate` | Structured versioned prompt templates |

## State Transitions

Invalid transitions return `409 Conflict` with `{ error: { code: "INVALID_STATE_TRANSITION", ... } }`.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> confirmed
  confirmed --> packed
  confirmed --> cancelled
  packed --> shipped
  packed --> cancelled
  shipped --> delivered
  delivered --> [*]
  cancelled --> [*]
```

- **Seller Onboarding:** `pending_review -> under_review | rejected`, `pending -> under_review | verified | rejected`, `under_review -> verified | rejected`, `verified -> suspended`, `suspended -> verified`, `rejected -> under_review`.
- **Returns:** `requested -> approved | rejected`, `approved -> received | refunded`, `received -> refunded` (`rejected` and `refunded` are terminal).
- **Settlements:** `pending -> approved | on_hold`, `on_hold -> pending | approved`, `approved -> paid` (`paid` is terminal).

## AI Orchestration Configuration

Configure via environment variables (`apps/api/.env.example`) — no credentials are hard-coded:

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_ASSISTANT_ENABLED` | `true` | Feature flag; when `false`, AI endpoints return `503 AI_DISABLED` without affecting core commerce APIs |
| `AI_PROVIDER` | `mock` | `mock` (deterministic local) or `openai_compatible` |
| `AI_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible base URL |
| `AI_API_KEY` | *(empty)* | API key (required only when `AI_PROVIDER=openai_compatible`) |
| `AI_MODEL` | `gpt-4o-mini` | Model identifier |
| `AI_TIMEOUT_MS` | `5000` | Per-attempt `AbortController` timeout |
| `AI_MAX_RETRIES` | `2` | Bounded exponential-backoff retries on transient errors (`429`, `5xx`, timeout, network) |
| `AI_MAX_TOKENS` | `400` | Output token cap |
| `AI_MAX_INPUT_CHARS` | `4000` | Input prompt budget guard |
| `AI_FALLBACK_TO_MOCK` | `true` | Falls back to deterministic mock provider after retries exhaust |

### Versioned Prompt Templates

- `catalog-summary@1.0.0`
- `seller-listing-copy@1.0.0`
- `return-triage@1.0.0`

Each template enforces Zod input validation and strict Zod output validation on the parsed JSON response.

### Metadata Audit Logging

`GET /api/v1/ai/requests` (admin only) exposes `id`, `correlationId`, `templateId`, `templateVersion`, `provider`, `model`, `outcome`, `fallbackUsed`, `attempts`, `latencyMs`, `estimatedInputTokens`, `outputTokens`, `errorCode`, and `createdAt`. Raw prompts, user text, and API keys are never persisted.

## Running Verification

```bash
npm run typecheck
npm run build
npm run test:api
# PowerShell users: substitute npm.cmd
```
