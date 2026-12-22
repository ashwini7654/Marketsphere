# Contributing to MarketSphere

## Branch Naming Strategy

Create short-lived branches from `dev` (or the active integration branch) using lowercase kebab-case prefixes:

- `feat/<scope>-<short-description>` — New capability (e.g., `feat/assessment-10-git-collaboration`)
- `fix/<scope>-<short-description>` — Bug or security fix (e.g., `fix/reservation-race-guard`)
- `docs/<short-description>` — Documentation updates
- `refactor/<scope>-<short-description>` — Internal cleanup without behavior change
- `chore/<short-description>` — Tooling, dependencies, or CI config

## Conventional Commits

Use [Conventional Commits](https://www.conventionalcommits.org/) for clear history and release notes:

```text
<type>(<optional-scope>): <imperative summary>

Examples:
feat(api): add idempotent reservation expiry sweep endpoint
fix(uploads): validate raw stem before sanitizing double extensions
docs(governance): document protected main branch and migration rules
test(pricing-feed): cover ROUND_HALF_UP promotion rounding edge cases
```

## Protected `main` Branch Rules

Configure the following GitHub branch protection rules on `main`:

1. **Require a pull request before merging** (minimum 1 approving review; 2 for DB migrations, security, or AI agent write tools).
2. **Require review from Code Owners** (enforces `.github/CODEOWNERS` on migrations, infra, and AI artifacts).
3. **Require status checks to pass before merging:** `typecheck`, `build`, `test:api`, `test:web`, `pytest`, and `eval:ai`.
4. **Require branches to be up to date** before merging.
5. **Require conversation resolution** before merging.
6. **Block force pushes** and **block branch deletions**.
7. **Disallow direct pushes** to `main` (even for admins in production repositories).

## Database Migration Review Workflow

1. **Forward-only versioned SQL:** Place new migrations in `apps/api/db/migrations/NNNN_short_name.sql`. Never edit an already-merged migration file.
2. **Expand-and-contract for breaking changes:**
   - Expand: add nullable/new column or table in PR 1.
   - Backfill & dual-write in application code.
   - Contract: drop old column only in a separate, explicitly reviewed follow-up PR.
3. **No destructive unreviewed drops:** Avoid `DROP TABLE`, `DROP COLUMN`, or `TRUNCATE` without explicit owner approval and verified backup/snapshot notes.
4. **Include rollback/recovery notes:** Every migration PR must document how to recover safely if the deploy is reverted (e.g., down SQL or feature-flag disablement).
5. **Verify locally:** Run `npm run test:api` (executes migrations and seed against embedded PostgreSQL / PGlite).

## AI Prompt, Tool & Agent Review Workflow

1. Update the versioned artifact file under `docs/ai-artifacts/`.
2. Add or bump the entry in `docs/ai-artifacts/registry.json` with `owner`, semantic `version`, `changeRationale`, and `rollbackTargetVersion` pointing to a previously approved version.
3. Run `npm run eval:ai` locally to validate schema integrity, rollback targets, zero embedded secrets, and deterministic fixture checks.
4. Document behavior, token/cost impact, security risk (prompt injection, XSS, PII redaction), and rollback instructions in the PR description.
