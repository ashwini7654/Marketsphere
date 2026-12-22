# Assessment 04 — Marketplace Security & AI Guardrails

Branch: `feat/assessment-04-marketplace-security`

## Threat Model Summary

| Threat | Mitigation Implemented |
| --- | --- |
| Forged, expired, or `alg: none` JWTs | Strict HS256 pinning (`src/security/jwt.ts`), `crypto.timingSafeEqual`, `typ` claim check, short-lived access tokens (`900s`). Never falls back to legacy headers when an `Authorization: Bearer` header is sent. |
| Refresh token theft / replay | Refresh token rotation (`src/security/tokens.ts`); reusing a rotated token revokes the entire token family immediately. Logout revokes access `jti` + refresh family. |
| Cross-seller / cross-customer data access | Server-side RBAC + resource ownership checks (`assertVendorAccess`, `assertOrderReadAccess`) on catalog SKUs, inventory, listings, settlements, orders, and returns. |
| Client-side price / discount tampering | Zod strips unknown fields and `priceLineItems` recomputes subtotal, promo discount, shipping, tax, and total strictly from authoritative SKU data. |
| Brute-force & abuse | Sliding-window rate limiters (`src/middleware/rateLimit.ts`) on `/auth`, `/checkout`, `/ai`, `/assistant`, and `/uploads` returning `429 RATE_LIMITED` + `Retry-After`. |
| Malicious file uploads / path traversal | Extension + MIME allowlist (`.png`, `.jpg`, `.jpeg`, `.webp`, `.csv`), magic-byte verification, `2 MB` size limit, filename sanitization, blocking `..`, `/`, `\`, null bytes, `.svg`, and double extensions (`shell.php.png`). |
| Browser/origin attacks | `helmet` CSP (`default-src 'none'; frame-ancestors 'none'`), `nosniff`, `no-referrer`, strict CORS origin allowlist (`CORS_ORIGIN`). |
| Prompt injection / exfiltration | Pattern guardrail (`detectPromptInjection`), delimiter sandboxing (`<untrusted_*>` tags), and `400 AI_PROMPT_BLOCKED` refusal before model calls. |
| PII / secret leakage to AI providers or logs | `redactSensitiveData` masks emails, phone numbers, card-like digits, Bearer tokens, API keys (`sk-`, `AKIA...`), and secret assignments prior to provider calls and audit storage. |
| Autonomous consequential AI actions | Human-in-the-loop (HITL) approval workflow (`POST /api/v1/ai/actions/propose` -> `POST /api/v1/ai/actions/:id/approve`) with admin gate, exact snapshot, timestamp, approver ID, and separation of duties (`proposer !== approver`). |
| XSS via AI output | `sanitizeStructuredOutput` strips `<script>` / `javascript:` and HTML-escapes all returned strings. |

## RBAC Matrix

| Capability | `customer` | `seller` | `warehouse_operator` | `support_agent` | `admin` |
| --- | :---: | :---: | :---: | :---: | :---: |
| Browse catalog / create checkout | Yes | Yes | Yes | Yes | Yes |
| Read own orders / returns | Own only | Orders w/ own SKUs | Read | All | All |
| Edit SKUs / inventory | No | Own vendor only | Inventory adjust | No | All |
| Advance order fulfillment status | No | Own orders | Yes | No | Yes |
| View settlements | No | Own vendor only | No | No | All |
| Upload product media | No | Yes | No | No | Yes |
| Admin overview / seller approval / disputes | No | No | No | No | Yes |
| AI `catalog-summary` | Yes | Yes | No | No | Yes |
| AI `seller-listing-copy` | No | Yes | No | No | Yes |
| AI `return-triage` | No | No | No | Yes | Yes |
| Propose consequential AI actions | No | Bulk price | No | Refund | All |
| Approve HITL AI actions | No | No | No | No | Yes (not self) |

## Auth Endpoints & Demo Roles

- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`

Seeded local test identities (password configurable via `DEMO_USER_PASSWORD`):
- `riya.patel@example.com` (`customer`), `daniel.kim@example.com` (`customer`)
- `seller@northstar.example` (`seller`, `vnd-northstar`), `seller@atelier.example` (`seller`, `vnd-atelier`)
- `warehouse@marketsphere.example` (`warehouse_operator`)
- `support@marketsphere.example` (`support_agent`)
- `admin@marketsphere.example` (`admin`)

Note: Set `ALLOW_LEGACY_HEADER_AUTH=false` in production (default automatically disables the Assessment 02 header adapter when `NODE_ENV=production`).

## Upload & Rate-Limit Rules

- **Uploads (`POST /api/v1/uploads/product-media`):** `seller` / `admin` only; PNG, JPEG, WEBP, CSV; extension must match MIME type and magic bytes; max `MAX_UPLOAD_BYTES` (default `2 MB`); rejects path traversal, null bytes, and double extensions.
- **Rate limits (default window `60s`):**
  - `AUTH_RATE_LIMIT_MAX=20`
  - `CHECKOUT_RATE_LIMIT_MAX=30`
  - `AI_RATE_LIMIT_MAX=30`
  - `UPLOAD_RATE_LIMIT_MAX=15`

## Running Verification

```bash
npm run typecheck
npm run build
npm run test:api
# PowerShell users: substitute npm.cmd
```
