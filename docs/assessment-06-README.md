# Assessment 06 — FastAPI Recommendation & Grounded AI Retrieval Service

Branch: `feat/assessment-06-recommendation-service`

## Overview

Assessment 06 extends `services/pricing-feed` with explainable product recommendation endpoints (co-purchase, category/tag similarity, personalized user history, cold-start trending fallback) and a separately testable async AI query endpoint (`POST /v1/ai/query`) featuring dependency-injected retriever/provider abstractions, bounded concurrency, timeouts, retries, rate limiting, graceful fallback, and latency/token metrics.

## Endpoints

### Recommendations & Discovery
- `GET /v1/recommendations/products/{product_id}?limit=4` — Similar & frequently bought together items (co-purchase frequency + category/Jaccard tag similarity). Unknown products fall back to trending (`fallback_used: true`).
- `GET /v1/recommendations/users/{user_id}?limit=4` — Personalized recommendations from synthetic purchase/view history (excludes already-purchased items). Cold-start/unknown users fall back to trending (`fallback_used: true`, `fallback_reason: "cold_start_user"`).
- `GET /v1/recommendations/trending?category=&limit=4` — Explainable cold-start fallback ranked by popularity + rating.

Every recommendation returns `score`, `reason_code`, and human-readable `reason_text`.

### AI Model & Retrieval Service
- `POST /v1/ai/query` — Tasks: `qa`, `classify`, `explain_recommendation`. Returns `answer`, `is_grounded`, `confidence`, `source_refs`, `model_version`, `fallback_used`, `disclaimer` (never presents generated output as verified fact), `latency_ms`, and `usage`.
- `GET /v1/ai/metrics` — In-memory counters for `total_requests`, `succeeded`, `fallback_count`, `rate_limited_count`, `concurrency_rejected_count`, token totals, and `avg_latency_ms`.

### Health & Readiness
- `GET /health` — Process liveness.
- `GET /ready` — Reports `recommender`, `retriever`, and `ai_provider` readiness alongside infrastructure placeholder checks.

## Sample Requests & Responses

### Product Recommendations
`GET /v1/recommendations/products/prd-arc-headphones?limit=2`
```json
{
  "context": "product",
  "target_id": "prd-arc-headphones",
  "fallback_used": false,
  "fallback_reason": null,
  "items": [
    {
      "product_id": "prd-lumen-lamp",
      "title": "Lumen Desk Task Lamp",
      "category": "home",
      "seller_id": "vnd-atelier",
      "price": "94.00",
      "score": 0.652,
      "reason_code": "co_purchased",
      "reason_text": "Frequently bought with Arc Wireless Headphones (2 orders)"
    }
  ],
  "total": 2
}
```

### Grounded AI Query
`POST /v1/ai/query`
```json
{
  "query": "What is the 30-day return policy?",
  "task": "qa",
  "max_sources": 3
}
```

## Resilience & Fallback Controls

- **Bounded Concurrency:** `asyncio.Semaphore(ai_max_concurrency)` with fast wait timeout (`ai_concurrency_wait_seconds`); saturated requests return `503`.
- **Timeouts & Retries:** Per-attempt `asyncio.wait_for(..., timeout=ai_timeout_seconds)` + bounded exponential backoff retries on transient provider errors/timeouts.
- **Graceful Degradation:** After retries exhaust, falls back to `DeterministicMockModelProvider` with `fallback_used: true` and reduced confidence score.
- **Rate Limiting:** Sliding-window limiter (`ai_rate_limit_max` / `ai_rate_limit_window_seconds`) returning `429` with `Retry-After`.
- **Dependency Injection:** FastAPI `Depends(...)` injects `RecommendationEngine`, `AIQueryOrchestrator`, `SlidingWindowRateLimiter`, and `AIMetricsCollector` for clean unit/integration testing via `app.dependency_overrides`.

## Running Tests & Benchmark

```bash
cd services/pricing-feed

# Run full pytest suite (Windows PowerShell)
.venv\Scripts\python.exe -m pytest

# Run deterministic recommendation benchmark
.venv\Scripts\python.exe -m scripts.benchmark_recommendations
```
