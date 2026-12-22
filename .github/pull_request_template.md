## Summary

<!-- Briefly describe what this PR changes, why, and any user-facing or operational impact. -->

## Linked Assessment / Issue

- Assessment / Ticket: <!-- e.g., Assessment 10 / #123 -->
- Branch: <!-- e.g., feat/assessment-10-git-collaboration -->

## Scope

- [ ] `apps/web`
- [ ] `apps/api`
- [ ] `services/pricing-feed`
- [ ] `infra/`
- [ ] `apps/api/db/migrations/` (or database layer)
- [ ] AI prompts / tools / agent definitions (`docs/ai-artifacts/`, `apps/api/src/modules/ai/`, `workflows/`, `mcp/`)
- [ ] `docs/` / `.github/`

## Tests Run

- [ ] `npm run typecheck`
- [ ] `npm run build`
- [ ] `npm run test:api`
- [ ] `npm run test:web` (if `apps/web` changed)
- [ ] `pytest` in `services/pricing-feed` (if Python service changed)
- [ ] `npm run eval:ai` (if AI prompts/tools/agents changed)

<!-- Paste concise command summaries or attach UI screenshots below. -->

## Database Migration Review Checklist

- [ ] Not applicable (no schema/migration changes)
- [ ] Migration is forward-only, versioned SQL (`NNNN_description.sql`), and idempotent where safe
- [ ] Rollback / recovery plan documented in the PR description (expand-and-contract preferred)
- [ ] No destructive unreviewed `DROP TABLE`, `DROP COLUMN`, or data-truncating statements
- [ ] Checked foreign keys, `CHECK` constraints, `UNIQUE` idempotency keys, and query indexes

## Security & Secrets Checklist

- [ ] No real secrets, API keys, `.env` files, or PII committed
- [ ] Auth / RBAC / resource-ownership boundaries enforced server-side
- [ ] All untrusted inputs validated with Zod / Pydantic; safe error envelopes (no stack traces)
- [ ] Rate limiting, CORS allowlist, and upload validation respected where applicable

## AI Prompt / Tool / Agent Review Checklist

- [ ] Not applicable (no AI prompt, tool, or agent changes)
- [ ] Prompt/agent version incremented in `docs/ai-artifacts/registry.json` with rationale & owner
- [ ] `rollbackTargetVersion` points to a previously approved version
- [ ] `npm run eval:ai` passed locally with deterministic fixtures
- [ ] Behavior, cost/token budget, security (injection/XSS/redaction), and regression risk reviewed
- [ ] Consequential write actions remain gated by human-in-the-loop approval and idempotency keys
