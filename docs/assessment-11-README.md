# Assessment 11 — Marketplace CI/CD Pipeline

Branch: `feat/assessment-11-ci-cd-pipeline`

## Pipeline Overview

```mermaid
flowchart LR
  Push["Push / PR<br/>(dev, main)"] --> Node["node<br/>typecheck · build · test:api · test:web"]
  Push --> Python["python<br/>pricing-feed pytest"]
  Push --> AIEval["ai-eval-gate<br/>npm run eval:ai"]
  Push --> Security["security<br/>.env check · secret scan · npm audit"]
  Push --> Docker["docker<br/>Compose validate · image builds"]

  Main["Push to main"] --> GHCR["publish-ghcr<br/>sha-xxxxxxx & latest"]
  GHCR --> Staging["deploy-staging<br/>environment: staging"]
  Staging --> Prod["deploy-production<br/>environment: production (manual approval)"]
  Dispatch["workflow_dispatch<br/>(rollback_tag)"] --> Rollback["rollback-production<br/>environment: production"]
```

## Workflows (`.github/workflows/`)

### [ci.yml](../.github/workflows/ci.yml)
Runs on `push` / `pull_request` to `dev` and `main` (plus `workflow_dispatch`):

- **`node`:** `npm ci` -> `npm run typecheck` -> `npm run build` -> `npm run test:api` -> `npm run test:web`; uploads `node-test-summaries` artifact.
- **`python`:** Installs `services/pricing-feed/requirements.txt` -> runs `pytest --junitxml=pytest-report.xml`; uploads `python-pytest-report` artifact.
- **`ai-eval-gate`:** Explicit deterministic gate running `npm run eval:ai` (registry schema, semantic versions, owner handles, rollback targets, embedded-secret scan, and deterministic fixtures — zero live paid model calls); uploads `ai-eval-report` artifact.
- **`security`:** Fails on committed `.env` files or common hardcoded secret prefixes (`AKIA`, `ghp_`, `sk-`); runs `npm audit --audit-level=high` in non-blocking advisory mode.
- **`docker`:** Validates both `infra/docker-compose.yml` and `infra/docker-compose.prod.yml` via `docker compose config --quiet`, and builds `web`, `api`, and `pricing-feed` images with no push and no secrets baked.
- **`live-ai-smoke`:** Strictly manual (`workflow_dispatch` with `run_live_ai_smoke: true`) and checks `secrets.AI_API_KEY` before running.

### [cd.yml](../.github/workflows/cd.yml)
Runs on `push` to `main` (or manual `workflow_dispatch` rollback):

- **`publish-ghcr`:** Publishes immutable `sha-<short>` and `latest` tags for `web`, `api`, and `pricing-feed` to GitHub Container Registry (`ghcr.io`) using `GITHUB_TOKEN` (`packages: write` scoped strictly to this job).
- **`deploy-staging`:** Deploys the immutable `sha` tag to the `staging` GitHub Environment with post-deploy smoke checks.
- **`deploy-production`:** Protected by `environment: production` (configure **Required reviewers** in GitHub Settings -> Environments -> `production` for manual approval gate).
- **`rollback-production`:** Triggered via `workflow_dispatch` with `rollback_tag` (e.g., `sha-a1b2c3d`) to revert production to a previously verified immutable GHCR image tag.

## Rollback Procedure

1. Identify the last known-good tag (`sha-<short>`) from GHCR or prior `cd.yml` runs.
2. Run **Actions -> CD -> Run workflow**, set `rollback_tag` to that tag, and approve the `production` environment gate.
3. Verify `/health` and `/ready` on both `api` and `pricing-feed`, and confirm the web storefront responds cleanly.
4. If rolling back an AI prompt change independently of code, follow [PROMPT_REVIEW_EXAMPLE.md](ai-artifacts/PROMPT_REVIEW_EXAMPLE.md).

## Running Local Checks

```bash
npm run eval:ai
npm run typecheck
npm run test:api
npm run test:web
# PowerShell users: substitute npm.cmd
```

## Note on Local YAML Validation

Neither `actionlint` nor `PyYAML`/`js-yaml` is pre-installed on this workstation; local checks verified workflow file readability, indentation/tab absence, required top-level GitHub Actions keys (`name`, `on`, `permissions`, `jobs`), job step structure, and `npm run eval:ai` integrity. Add `actionlint` in CI or locally for full expression type-checking.
