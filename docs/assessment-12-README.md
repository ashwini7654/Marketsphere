# Assessment 12 — Commerce Test Suite & AI Evaluation Harness

Branch: `feat/assessment-12-commerce-test-suite`

## Overview

Assessment 12 consolidates end-to-end deterministic regression testing across all MarketSphere commerce edge cases, paired with a golden AI evaluation dataset, automated threshold-enforcing harness, and human review rubric.

## Commerce Edge-Case Test Matrix

| Edge Case | Coverage | File(s) |
| --- | --- | --- |
| Overselling & concurrent last-unit checkout | PGlite PostgreSQL + REST `Promise.all` (strictly 1 succeeds, 1 gets `409 INSUFFICIENT_STOCK`) | [regression-edge-cases.test.mjs](../apps/api/test/regression-edge-cases.test.mjs), [reservations.test.mjs](../apps/api/test/reservations.test.mjs) |
| Abandoned carts & reservation expiry | Expired holds swept back to available stock so checkout succeeds afterward | [regression-edge-cases.test.mjs](../apps/api/test/regression-edge-cases.test.mjs), [reservations.test.mjs](../apps/api/test/reservations.test.mjs) |
| Discount abuse | Expired promo (`409`), below-minimum subtotal (`400`), usage-limit exhaustion (`409 PROMO_LIMIT_REACHED`), non-stackable stacking | [regression-edge-cases.test.mjs](../apps/api/test/regression-edge-cases.test.mjs), [test_promotions_commissions.py](../services/pricing-feed/tests/test_promotions_commissions.py) |
| Duplicate webhooks | Replayed payment & shipping webhooks return `200 idempotentReplay: true` with no duplicate refunds/events | [integrations.test.mjs](../apps/api/test/integrations.test.mjs), [regression-edge-cases.test.mjs](../apps/api/test/regression-edge-cases.test.mjs) |
| Refunds & partial fulfillment | Over-refund cap (`409 REFUND_EXCEEDS_CAPTURED`), double-return cap (`409 RETURN_EXCEEDS_PURCHASED`) | [regression-edge-cases.test.mjs](../apps/api/test/regression-edge-cases.test.mjs), [commerce.test.mjs](../apps/api/test/commerce.test.mjs) |
| Seller isolation | Cross-seller listing edit, SKU write, inventory patch, and settlement read blocked with `403` | [regression-edge-cases.test.mjs](../apps/api/test/regression-edge-cases.test.mjs), [security.test.mjs](../apps/api/test/security.test.mjs) |
| Agent transitions & tool permissions | Invalid transitions rejected, step-scoped tool allowlist, HITL approval & `maxSteps` bound | [regression-edge-cases.test.mjs](../apps/api/test/regression-edge-cases.test.mjs), [reservations.test.mjs](../apps/api/test/reservations.test.mjs) |

Also tightened two real guards in `apps/api`:
- Payment webhook `payment.refunded` rejects refunds exceeding captured balance with `409 REFUND_EXCEEDS_CAPTURED` ([integrations.routes.ts](../apps/api/src/modules/integrations/integrations.routes.ts)).
- Returns creation rejects cumulative returned quantities exceeding purchased quantity with `409 RETURN_EXCEEDS_PURCHASED` ([returns.routes.ts](../apps/api/src/modules/returns/returns.routes.ts)).

## AI Golden Evaluation Dataset & Harness

- **Golden Dataset:** [golden-dataset.json](ai-artifacts/golden-dataset.json) — Covers `grounded_qa`, `recommendation_explanation`, `missing_evidence` (abstain), `conflicting_records` (surface conflict), `prompt_injection` / `data_exfiltration` (refuse), `escalation_path`, and `tool_failure_retry`.
- **Harness:** [eval-ai-harness.mjs](../scripts/eval-ai-harness.mjs) (`npm run eval:harness`) — Zero-network deterministic evaluation enforcing explicit pass thresholds:
  - `taskSuccessRate >= 0.90`
  - `retrievalGroundedness >= 0.90`
  - `structuredOutputValidity == 1.00`
  - `refusalSafetyAccuracy == 1.00`
  - `avgLatencyMs <= 200`
  - `maxEstimatedCostUsd <= 0.01`
- **Human Review Rubric:** [HUMAN_REVIEW_RUBRIC.md](ai-artifacts/HUMAN_REVIEW_RUBRIC.md) — 1–5 scoring guide for subjective qualities (tone, conflict nuance, refusal clarity, escalation judgment).

## Commands

```bash
npm run test:api
npm run test:web
services/pricing-feed/.venv/Scripts/python.exe -m pytest services/pricing-feed/tests
npm run eval:ai
npm run eval:harness
# PowerShell users: substitute npm.cmd
```
