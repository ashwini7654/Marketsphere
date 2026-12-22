# Assessment 01 — Marketplace Storefront, Seller & Admin UI

Branch: `feat/assessment-01-storefront-ui`

## Overview

Assessment 01 delivers the minimal, responsive multi-vendor storefront, seller catalog/inventory workspace, admin overview dashboard, and optional AI-assisted UX drawer across `apps/web` and `apps/api`.

## Setup

1. **Install workspace dependencies** (from repository root):

   ```bash
   npm install
   # PowerShell with execution policy restrictions: npm.cmd install
   ```

2. **Environment variables (optional for local defaults)**:
   - `apps/web/.env.example`:
     - `NEXT_PUBLIC_API_URL=http://localhost:4000`
     - `NEXT_PUBLIC_AI_ASSISTANT_ENABLED=true` (set to `false` to hide the assistant trigger entirely)
   - `apps/api/.env.example`:
     - `PORT=4000`
     - `CORS_ORIGIN=http://localhost:3000`
     - `AI_ASSISTANT_ENABLED=true` (set to `false` to simulate AI unavailability with `503 AI_UNAVAILABLE`)

3. **Run services locally** (two terminals):

   ```bash
   npm run dev:api   # http://localhost:4000
   npm run dev:web   # http://localhost:3000
   ```

## Routes (`apps/web`)

### Customer
- `/` — Catalog discovery with search, category filter, min/max price filter, and sort.
- `/products/[id]` — Product detail view with variant/SKU selector, stock badge, specs, and add-to-cart.
- `/cart` — Cart management with quantity adjustments, removal, subtotal/shipping/tax summary, and checkout CTA.
- `/checkout` — Zod-validated shipping form, placeholder payment method selector, server-side order creation, and order confirmation screen.
- `/orders` — Order tracking list and lookup by ID, customer, or product.
- `/orders/[id]` — Shipment progress timeline, items, shipping address, and totals.

### Seller
- `/seller` — Vendor filter, listings table, and create/edit listing form with dynamic SKU rows (Zod validated).
- `/seller/inventory` — SKU-level stock summary, low/out-of-stock filter, and inline stock/threshold adjustment.

### Admin
- `/admin` — Marketplace KPI overview (GMV, sellers, SKUs, low-stock alerts, open disputes), sellers table, recent orders, and disputes summary.

## Backend Endpoints (`apps/api`)

All deterministic seed data lives under `apps/api/src/data/` (`types.ts`, `seed.ts`, `store.ts`) behind typed client functions in `apps/web/src/lib/api.ts`. Input validation is enforced with **Zod** on both frontend and backend. Errors return safe JSON envelopes (`code`, `message`, optional `fieldErrors`, `requestId`) and never expose stack traces.

- `GET /api/v1/catalog/categories`
- `GET /api/v1/catalog/products?q=&category=&minPrice=&maxPrice=&sort=`
- `GET /api/v1/catalog/products/:id`
- `GET /api/v1/orders?q=`
- `GET /api/v1/orders/:id`
- `POST /api/v1/orders`
- `GET /api/v1/vendors`
- `GET /api/v1/seller/products?vendorId=`
- `POST /api/v1/seller/products`
- `PUT /api/v1/seller/products/:id`
- `GET /api/v1/seller/inventory?vendorId=&lowStockOnly=`
- `PATCH /api/v1/seller/inventory/:skuId`
- `GET /api/v1/admin/overview`
- `GET /api/v1/assistant/status`
- `POST /api/v1/assistant/stream` (NDJSON progressive streaming with catalog/order citations)
- `POST /api/v1/assistant/feedback`

## Architecture Decisions

- **Strict API boundary:** `apps/web` has no inline seed arrays; all records come from `apps/api` via typed fetch helpers and TanStack Query (`useQuery` / `useMutation` with targeted cache invalidation).
- **Shared validation discipline:** Forms validate client-side with Zod (`apps/web/src/lib/schemas.ts`) before submitting, and `apps/api` re-validates every request with matching Zod schemas (`apps/api/src/modules/*/*.schemas.ts`). Order totals are always computed server-side from authoritative SKU prices.
- **Safe error handling:** `ApiClientError` and the Express `errorHandler` strip internal stack traces and present clear recovery actions.
- **Optional AI UX:** The assistant drawer is context-aware (`customer`, `seller`, `admin`), streams progressive NDJSON chunks, supports request cancellation via `AbortController`, keeps conversation history in `sessionStorage`, records helpful / correction feedback, and shows clickable source citations linking to `/products/[id]` or `/orders/[id]`. Disabling or failing the AI endpoint never blocks core storefront, cart, checkout, seller, or admin flows.
- **Cart state:** Persisted in `localStorage` via `CartProvider` so refreshes preserve line items until order confirmation clears the cart.

## Running Tests & Checks

```bash
# Typecheck both workspaces
npm run typecheck

# Production build for both workspaces
npm run build

# API tests (Node test runner)
npm run test:api

# Web tests (Vitest + React Testing Library)
npm run test:web

# Run all JS/TS tests
npm run test
```

Web tests cover:
- Catalog discovery, search filtering, empty state, and safe API error handling (`catalog.test.tsx`).
- Checkout Zod validation errors and order confirmation success path (`checkout.test.tsx`).
- Seller listing creation Zod validation errors (`seller.test.tsx`).
- AI assistant streaming, citations, helpful feedback, and `503 AI_UNAVAILABLE` fallback (`assistant.test.tsx`).
