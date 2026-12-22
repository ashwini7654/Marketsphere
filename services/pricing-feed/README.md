# `services/pricing-feed`

Python 3, FastAPI, Pydantic, and pytest service for MarketSphere.

## Ownership

- **Pricing** — Dynamic pricing evaluation and rule checks (`app/routers/pricing.py`).
- **Commissions** — Marketplace commission and fee calculation (`app/routers/commissions.py`).
- **Bulk Feeds** — Catalog/inventory feed ingestion and export (`app/routers/feeds.py`).
- **Recommendations / AI Retrieval** — Product similarity and retrieval endpoints (`app/routers/recommendations.py`).

## Endpoints (Step 0)

- `GET /health` — Process liveness check.
- `GET /ready` — Readiness check (placeholder dependency statuses).
- `GET /v1/pricing/status` — Pricing module scaffold status.
- `GET /v1/commissions/status` — Commissions module scaffold status.
- `GET /v1/feeds/status` — Bulk feeds module scaffold status.
- `GET /v1/recommendations/status` — Recommendations / AI retrieval module scaffold status.
- `GET /docs` — OpenAPI interactive docs (FastAPI built-in).

All responses echo or generate `X-Request-Id`.

## Local Setup & Commands

```bash
cd services/pricing-feed
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS / Linux:      source .venv/bin/activate
pip install -r requirements.txt

uvicorn app.main:app --reload --port 8000
pytest
```
