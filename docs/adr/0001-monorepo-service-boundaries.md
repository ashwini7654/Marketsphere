# ADR 0001: Monorepo Layout and Polyglot Service Boundaries

- **Status:** Proposed
- **Date:** 2026-12-22

## Context

MarketSphere requires a web frontend, a transactional multi-vendor REST API, and a dedicated service for pricing evaluation, commissions, bulk feeds, and AI retrieval/recommendations. Keeping them in a single repository simplifies coordination, documentation, and local onboarding during early development.

## Decision

Organize the repository as a monorepo with clear top-level boundaries:

- `apps/web` — Next.js App Router (TypeScript, Tailwind CSS, TanStack Query)
- `apps/api` — Node.js + Express.js + TypeScript modular REST API
- `services/pricing-feed` — Python 3 + FastAPI + Pydantic + pytest
- `infra/` — Docker and Docker Compose placeholders
- `docs/` — Architecture notes, ADRs, and assessment documentation

Node.js apps are managed via npm workspaces (`apps/*`). The Python service manages its own dependencies via `pyproject.toml` and `requirements.txt`.

## Consequences

- Single PRs can update contracts, docs, and consumers together.
- `apps/api` and `services/pricing-feed` can be deployed and scaled independently.
- Tooling must remain clearly separated between Node workspaces and Python virtual environments.
