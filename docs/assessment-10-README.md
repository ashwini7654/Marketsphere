# Assessment 10 — Git Collaboration, Reviews & Versioned AI Artifacts

Branch: `feat/assessment-10-git-collaboration`

## Governance Artifacts (`.github/`)

- [PULL_REQUEST_TEMPLATE.md](../.github/PULL_REQUEST_TEMPLATE.md) — Covers summary, linked assessment/branch, scope, tests run, DB migration review checklist, security/secrets checklist, and AI prompt/tool/agent review checklist.
- [CODEOWNERS](../.github/CODEOWNERS) — Maps `apps/web/`, `apps/api/`, `services/pricing-feed/`, `infra/`, database migrations (`apps/api/db/migrations/` and `apps/api/src/db/`), and AI prompt/tool/agent files to responsible owners.
- [CONTRIBUTING.md](../.github/CONTRIBUTING.md) — Documents branch naming (`feat/...`, `fix/...`, `docs/...`), Conventional Commits, protected `main` branch rules, forward-only database migration reviews, and AI artifact change governance.

## Protected `main` Branch Settings (Recommended)

- Require PR before merging (1+ approval; 2+ for DB migrations, security, and write-capable AI tools)
- Require CODEOWNER approval
- Require passing status checks: `typecheck`, `build`, `test:api`, `test:web`, `pytest`, `eval:ai`
- Require up-to-date branch and resolved review conversations
- Block force pushes and branch deletions

## Versioned AI Artifacts (`docs/ai-artifacts/`)

- [registry.json](../docs/ai-artifacts/registry.json) — Manifest tracking `owner`, semantic `version`, `status`, `changeRationale`, `rollbackTargetVersion`, `artifactPath`, and non-secret `modelConfig` across:
  - **Prompts:** `catalog-summary` (`1.0.0`, `1.1.0`), `seller-listing-copy` (`1.0.0`), `return-triage` (`1.0.0`)
  - **Tools:** `get_order_status`, `get_shipment_tracking`, `create_return_request`, `trigger_refund_draft`
  - **Agents:** `order-resolution-workflow` (`1.0.0`, `maxSteps: 6`)
- [eval-fixtures.json](../docs/ai-artifacts/eval-fixtures.json) — Deterministic zero-network fixture checks.
- [PROMPT_REVIEW_EXAMPLE.md](../docs/ai-artifacts/PROMPT_REVIEW_EXAMPLE.md) — Before/after PR review matrix for `catalog-summary` (`1.0.0` -> `1.1.0`) covering behavior, security, cost, and regression risk, plus the step-by-step rollback procedure.

## Local Evaluation & Rollback

```bash
# Validate registry integrity, rollback targets, secret scan, and deterministic fixtures
npm run eval:ai

# PowerShell users: substitute npm.cmd
```

To roll back an approved prompt or agent change:
1. Revert or point active runtime config to the entry's `rollbackTargetVersion` (e.g., `catalog-summary@1.0.0`).
2. Mark the rolled-back version `"status": "deprecated"` in `docs/ai-artifacts/registry.json` (preserve history — do not delete).
3. Re-run `npm run eval:ai` and `npm run test:api`.

## Running Verification

```bash
npm run eval:ai
npm run typecheck
npm run test:api
```
