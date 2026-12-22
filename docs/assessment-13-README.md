# Assessment 13 – Marketplace API Documentation

This assessment publishes machine-readable API contracts, a ready-to-import Postman collection, separated MCP tool JSON Schemas, and AI/agent documentation for the MarketSphere Express API (`apps/api`).

## Artifacts

| Artifact | Path | Format |
| --- | --- | --- |
| OpenAPI Specification | [openapi.json](file:///E:/Assesment/04_Marketsphere/docs/api/openapi.json) | OpenAPI 3.1.0 (JSON) |
| Postman Collection | [marketsphere.postman_collection.json](file:///E:/Assesment/04_Marketsphere/docs/api/marketsphere.postman_collection.json) | Postman Collection v2.1.0 |
| Read-only MCP Tool Schemas | [docs/api/schemas/read-only/](file:///E:/Assesment/04_Marketsphere/docs/api/schemas/read-only/) | JSON Schema Draft 2020-12 |
| Write MCP Tool Schemas | [docs/api/schemas/write/](file:///E:/Assesment/04_Marketsphere/docs/api/schemas/write/) | JSON Schema Draft 2020-12 |
| Contract Validation Test | [api-docs.test.mjs](file:///E:/Assesment/04_Marketsphere/apps/api/test/api-docs.test.mjs) | Node test runner (`node:test`) |

Using JSON for OpenAPI (`openapi.json`) avoids external YAML parser dependencies in local environments and CI while staying directly consumable by Swagger UI, Redoc, Postman, and code generators.

## Viewing & Importing the Contracts

### OpenAPI 3.1 (`docs/api/openapi.json`)

- **Swagger UI / Redoc / Stoplight Studio:** Open or drag in `docs/api/openapi.json`.
- **VS Code:** Install an OpenAPI preview extension (e.g., *OpenAPI (Swagger) Editor*) and preview `docs/api/openapi.json`.
- **CLI (optional):** Serve locally with Swagger CLI or Redocly CLI, or import directly into Postman via **Import → File → `docs/api/openapi.json`**.

The spec documents:
- Core commerce routes under `/api/v1/...`: `auth`, `vendors`, `sellers`, `catalog`, `seller/products`, `seller/inventory`, `reservations`, `cart`, `checkout`, `orders`, `promotions`, `returns`, `reviews`, `settlements`, `uploads`, `admin`, and `integrations` (payments, shipping, storage, webhooks).
- AI, workflow, and MCP routes: `/api/v1/assistant`, `/api/v1/ai`, `/api/v1/workflows`, and `/api/v1/mcp`.
- Security schemes: `bearerAuth` (short-lived HS256 JWT) and `webhookSignature` (HMAC-SHA256 via `X-Webhook-Signature`).
- Standard headers & parameters: `X-Request-Id`, `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, `Retry-After`, `page`, `limit`, and `Idempotency-Key`.
- Reusable error contract (`ErrorEnvelope`) for HTTP `400`, `401`, `403`, `404`, `409`, and `429`.

### Postman Collection (`docs/api/marketsphere.postman_collection.json`)

1. Open Postman → **Import** → select `docs/api/marketsphere.postman_collection.json`.
2. Verify the collection variables:
   - `baseUrl`: `http://localhost:4000`
   - `accessToken`: populated after running **Auth → Login**
   - `sellerId`: `vnd-northstar`
   - `idempotencyKey`: `idem-postman-001` (change per new mutation test)
   - `orderId`: `ORD-1042`
   - `reservationId`: populated after running **Inventory & Reservations → Reserve Stock**
3. Folders match the API modules: *Auth*, *Catalog & Sellers*, *Inventory & Reservations*, *Cart, Checkout & Orders*, *Promotions, Returns, Reviews & Settlements*, *Integrations & Webhooks*, and *AI, Workflows & MCP*.

### MCP Tool JSON Schemas (`docs/api/schemas/`)

Tool schemas are strictly separated by side-effect profile:

- **Read-only (`docs/api/schemas/read-only/`)**
  - `get_order_status.schema.json` — `customer`, `seller`, `support_agent`, `admin` (timeout `1500ms`)
  - `get_shipment_tracking.schema.json` — `customer`, `seller`, `warehouse_operator`, `support_agent`, `admin` (timeout `1500ms`)
- **Write (`docs/api/schemas/write/`)**
  - `create_return_request.schema.json` — `customer`, `support_agent`, `admin` (timeout `2500ms`, requires `x-marketsphere-requires-explicit-approval: true` and `x-marketsphere-requires-idempotency-key: true`)
  - `trigger_refund_draft.schema.json` — `support_agent`, `admin` (timeout `2500ms`, creates draft pending approval; never auto-captures)

## AI, Agent & Tool Documentation

### Versioned Prompts, Tools & Agents

Source of truth: [registry.json](file:///E:/Assesment/04_Marketsphere/docs/ai-artifacts/registry.json).

| Kind | ID / Name | Approved Versions | Rollback Target | Notes |
| --- | --- | --- | --- | --- |
| Prompt | `catalog-summary` | `1.0.0`, `1.1.0` | `1.0.0` (from `1.1.0`) | Delimiter-hardened, capped at 4 bullets (`maxTokens: 280`, `temperature: 0.1`) |
| Prompt | `seller-listing-copy` | `1.0.0` | — | Hype-free SEO title, description, and tags (`maxTokens: 400`, `temperature: 0.2`) |
| Prompt | `return-triage` | `1.0.0` | — | Conservative return classification (`maxTokens: 250`, `temperature: 0.0`) |
| Agent | `order-resolution-workflow` | `1.0.0` | — | Bounded 6-step graph with checkpoint resume and HITL approval |
| Tool | `get_order_status` | `1.0.0` | — | Read-only, scoped by customer ownership |
| Tool | `get_shipment_tracking` | `1.0.0` | — | Read-only carrier tracking lookup |
| Tool | `create_return_request` | `1.0.0` | — | Explicit approval + idempotency + compensating rollback |
| Tool | `trigger_refund_draft` | `1.0.0` | — | Explicit approval + idempotency; never auto-captures |

### Model & Provider Configuration

| Env Var | Default | Purpose |
| --- | --- | --- |
| `AI_PROVIDER` | `mock` | Provider boundary (`mock` or `openai_compatible`) |
| `AI_MODEL` | `deterministic-mock-v1` | Model identifier sent to the configured provider |
| `AI_BASE_URL` | *(unset)* | Optional OpenAI-compatible endpoint base URL |
| `AI_API_KEY` | *(unset)* | Secret API key (never committed or logged) |
| `AI_TIMEOUT_MS` | `5000` | Per-request provider timeout |
| `AI_MAX_RETRIES` | `2` | Bounded backoff retries on transient errors |
| `AI_MAX_TOKENS` | `400` | Max completion tokens |
| `AI_FALLBACK_TO_MOCK` | `true` | Degrade safely to deterministic mock on provider failure |
| `AI_ASSISTANT_ENABLED` | `true` | Feature flag for storefront/seller assistant |
| `AGENT_WORKFLOW_ENABLED` | `true` | Feature flag for stateful resolution workflow |

### Retrieval Sources, Grounding & Citations

- **Sources:** Catalog products, orders, and approved policy/FAQ documents stored in `ai_documents` / `ai_document_chunks` (scoped by `tenant_id`, `seller_id`, `role_scope`, and `access_scope`).
- **Vector storage:** Uses portable `DOUBLE PRECISION[]` in local/embedded PostgreSQL tests; production environments can enable `pgvector` via `optional/0003_pgvector_extension.sql`.
- **Citations:** `POST /api/v1/assistant/stream` emits NDJSON chunks including grounded `citations` referencing `/products/{id}` or `/orders/{id}`. In `services/pricing-feed`, `POST /v1/ai/query` returns `source_refs`, `is_grounded`, `confidence`, and `disclaimer`.

### Privacy, Data Retention & Rate Limits

- **Redaction:** `redactSensitiveData` masks emails, phone numbers, card-like sequences, tokens, and API keys before sending to or logging from model providers.
- **Audit metadata:** `GET /api/v1/ai/requests` stores request metadata, latency, outcome, and correlation IDs only — never raw prompts, user content, or secrets.
- **Retention & revocation:** Chunks carrying expired `retention_until` timestamps or non-null `deleted_at` / `revoked_at` values are excluded from retrieval queries.
- **Rate limits:** `/auth` 20/min, `/checkout` 30/min, `/ai` + `/assistant` + `/workflows` + `/mcp` 30/min, `/uploads` 15/min. Exceeding limits returns `429` with `RateLimit-*` and `Retry-After` headers.

### Human-Approval Checkpoints

- **AI action proposals:** `POST /api/v1/ai/actions/propose` creates a pending proposal; an `admin` approves via `POST /api/v1/ai/actions/:id/approve` (self-approval is rejected). Records persist `approvedBy`, `decidedAt`, and `exactActionSnapshot`.
- **Workflow resolution gate:** Write actions pause in `AWAITING_APPROVAL` until approved via `POST /api/v1/workflows/resolutions/:id/approve`.
- **MCP write tools:** Require `explicitApproval: true` and an `Idempotency-Key` header on every call.

### Known Limitations

- Default dev/test runtime uses in-memory stores for fast startup (PostgreSQL repositories and SQL migrations are wired under `apps/api/src/db/` and `apps/api/db/migrations/`).
- Default AI runtime uses `deterministic-mock-v1` until `AI_PROVIDER=openai_compatible`, `AI_BASE_URL`, and `AI_API_KEY` are supplied.
- `ALLOW_LEGACY_HEADER_AUTH` is automatically disabled whenever `NODE_ENV=production`.

## AI & MCP Request Sequence Diagram

```mermaid
sequenceDiagram
    actor User
    participant API as "MarketSphere API (/api/v1)"
    participant Auth as "Auth / RBAC / Redaction"
    participant RAG as "Retrieval / Planner"
    participant MCP as "MCP Tool Executor"
    participant HITL as "Human Approval Gate"

    User->>API: "User Request (Bearer JWT + optional Idempotency-Key)"
    API->>Auth: "Verify JWT, role scope, rate limit & redact PII"
    Auth-->>API: "Authorized context + safe prompt"
    API->>RAG: "Retrieve isolated chunks (tenant/role/not revoked)"
    RAG-->>API: "Grounded evidence + citations + planned tool call"
    API->>MCP: "Invoke allowlisted tool (JSON Schema / Zod validated)"
    alt Read-only tool
        MCP-->>API: "Validated read result"
    else Write tool
        MCP->>HITL: "Check explicitApproval + pause for admin if required"
        HITL-->>MCP: "Approved (approvedBy, decidedAt, snapshot)"
        MCP-->>API: "Idempotent write result (or compensating rollback)"
    end
    API-->>User: "Final Response (citations, X-Request-Id, metadata)"
```

## Verification

Run the API test suite (includes OpenAPI, Postman, and MCP JSON Schema validation via `apps/api/test/api-docs.test.mjs`):

```bash
npm run test:api
```

On Windows PowerShell where `npm.ps1` is blocked by execution policy:

```powershell
npm.cmd run test:api
```
