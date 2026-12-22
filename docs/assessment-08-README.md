# Assessment 08 — Third-Party Integrations & MCP Tool Calling

Branch: `feat/assessment-08-third-party-integrations`

## Overview

Assessment 08 introduces env-configured sandboxed third-party adapters (payment, shipping, email, object storage), HMAC-SHA256 webhook verification with event deduplication, bounded retry/timeout resilience, and a controlled MCP-compatible tool-calling layer separating read-only and write/action tools.

## Adapter Interfaces (`apps/api/src/modules/integrations/`)

All providers are configured via environment variables (`apps/api/.env.example`) with zero hard-coded real secrets:

| Adapter | Routes | Controls |
| --- | --- | --- |
| Payment Sandbox | `POST /api/v1/integrations/payments/intents`, `POST /api/v1/integrations/webhooks/payments` | Idempotent intent creation, `X-Webhook-Signature` HMAC-SHA256 check on raw body, `provider_event_id` deduplication preventing duplicate refunds/charges |
| Shipping Sandbox | `POST /api/v1/integrations/shipping/shipments`, `GET /api/v1/integrations/shipping/track/:trackingNumber`, `POST /api/v1/integrations/webhooks/shipping` | Idempotent label creation, `X-Shipping-Signature` HMAC-SHA256 check, safe order timeline updates (never corrupts `cancelled` / `delivered` orders) |
| Email Adapter | `POST /api/v1/integrations/email/send` | Bounded timeout + exponential-backoff retry (`withRetryAndTimeout`), PII redaction before storing delivery logs |
| Object Storage Adapter | `POST /api/v1/integrations/storage/objects`, `GET /api/v1/integrations/storage/objects?key=` | Extension/MIME allowlist (PNG/JPEG/WEBP/PDF), `MAX_UPLOAD_BYTES` limit, sanitized filenames, rejects `..` / `\` / invalid keys |

## Webhook Verification & Event Deduplication

- Express captures `req.rawBody` via `express.json({ verify })` in [app.ts](../apps/api/src/app.ts).
- `verifyWebhookSignature` ([resilience.ts](../apps/api/src/modules/integrations/resilience.ts)) computes HMAC-SHA256 against the raw body and compares with `crypto.timingSafeEqual` (accepting optional `sha256=` prefix). Invalid/tampered payloads return `401 INVALID_WEBHOOK_SIGNATURE`.
- `webhookEventStore` persists processed `provider:providerEventId` keys. Replayed events return `200` with `{ received: true, idempotentReplay: true }` without re-applying side effects.

## Controlled MCP / Tool Calling (`apps/api/src/modules/mcp/`)

- `GET /api/v1/mcp/tools` — Lists registered tool metadata, `accessMode`, `allowedRoles`, and `timeoutMs`.
- `POST /api/v1/mcp/invoke` — Authenticated invocation enforcing:
  - **Role & ownership separation:**
    - Read-only: `get_order_status` (customers restricted to own orders), `get_shipment_tracking`.
    - Write/action: `create_return_request`, `trigger_refund_draft` (never auto-captures refunds).
  - **Safety blocklist (`assertSafeToolArgs`):** Blocks arbitrary URLs (`http://`, `https://`, `file://`), SQL statements, shell commands (`rm -rf`, `$(...)`, backticks), and path traversal (`../`).
  - **Strict Zod validation on BOTH inputs and outputs** before returning data to models/callers.
  - **Write tool gates:** Requires `explicitApproval: true` (`400 APPROVAL_REQUIRED`), `idempotencyKey` (`400 IDEMPOTENCY_KEY_REQUIRED`), and supports compensating rollback on downstream failure (`500 TOOL_COMPENSATED`).
- `GET /api/v1/mcp/audit` (`admin` only) — Audit log recording `correlationId`, `toolName`, `accessMode`, `actorId`, `actorRole`, `idempotencyKey`, `outcome`, and redacted summary.

## Running Verification

```bash
npm run typecheck
npm run build
npm run test:api
# PowerShell users: substitute npm.cmd
```
