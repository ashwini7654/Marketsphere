import asyncio

import httpx
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.routers.ai import (
    get_ai_metrics,
    get_ai_orchestrator,
    get_ai_rate_limiter,
)
from app.services.ai_query import (
    AIMetricsCollector,
    AIQueryOrchestrator,
    InMemoryGroundedRetriever,
    ProviderTransientError,
)
from app.services.rate_limit import SlidingWindowRateLimiter


def test_readiness_includes_recommender_retriever_and_ai_provider() -> None:
    client = TestClient(app)
    res = client.get("/ready")
    assert res.status_code == 200
    checks = res.json()["checks"]
    assert checks["recommender"] == "ready"
    assert checks["retriever"] == "ready"
    assert checks["ai_provider"] in {"ready", "disabled"}


def test_ai_grounded_qa_and_classification_with_evidence() -> None:
    metrics = AIMetricsCollector()
    limiter = SlidingWindowRateLimiter(max_requests=10, window_seconds=60)
    app.dependency_overrides[get_ai_metrics] = lambda: metrics
    app.dependency_overrides[get_ai_rate_limiter] = lambda: limiter
    try:
        client = TestClient(app)
        qa_res = client.post(
            "/v1/ai/query",
            json={"query": "What is the 30-day return policy?", "task": "qa"},
        )
        assert qa_res.status_code == 200
        body = qa_res.json()
        assert body["is_grounded"] is True
        assert body["fallback_used"] is False
        assert len(body["source_refs"]) >= 1
        assert any(r["source_ref"] == "policy:returns-30-day" for r in body["source_refs"])
        assert "verify" in body["disclaimer"].lower()
        assert body["usage"]["input_tokens"] > 0

        cls_res = client.post(
            "/v1/ai/query",
            json={"query": "My package arrived damaged, need a refund", "task": "classify"},
        )
        assert cls_res.status_code == 200
        assert "returns_and_refunds" in cls_res.json()["answer"]

        snap = client.get("/v1/ai/metrics").json()
        assert snap["succeeded"] == 2
    finally:
        app.dependency_overrides.clear()


def test_ai_provider_timeout_and_failure_falls_back_gracefully() -> None:
    class FailingProvider:
        model_version = "primary-failing-v1"
        calls = 0

        async def generate(self, query, task, evidence):
            self.calls += 1
            raise ProviderTransientError("upstream 503")

    failing = FailingProvider()
    metrics = AIMetricsCollector()
    settings = Settings(
        ai_max_retries=1,
        ai_retry_backoff_seconds=0.005,
        ai_timeout_seconds=0.2,
    )
    orch = AIQueryOrchestrator(
        settings=settings,
        retriever=InMemoryGroundedRetriever(),
        provider=failing,
        metrics=metrics,
    )
    app.dependency_overrides[get_ai_orchestrator] = lambda: orch
    app.dependency_overrides[get_ai_metrics] = lambda: metrics
    app.dependency_overrides[get_ai_rate_limiter] = lambda: SlidingWindowRateLimiter(10, 60)
    try:
        client = TestClient(app)
        res = client.post(
            "/v1/ai/query",
            json={"query": "Tell me about Arc Wireless Headphones", "task": "qa"},
        )
        assert res.status_code == 200
        body = res.json()
        assert failing.calls == 2  # initial + 1 retry
        assert body["fallback_used"] is True
        assert body["model_version"] == "deterministic-mock-v1"
        assert metrics.snapshot().fallback_count == 1
    finally:
        app.dependency_overrides.clear()


def test_ai_rate_limiting_returns_429() -> None:
    metrics = AIMetricsCollector()
    limiter = SlidingWindowRateLimiter(max_requests=2, window_seconds=60)
    app.dependency_overrides[get_ai_rate_limiter] = lambda: limiter
    app.dependency_overrides[get_ai_metrics] = lambda: metrics
    try:
        client = TestClient(app)
        r1 = client.post("/v1/ai/query", json={"query": "shipping threshold"})
        r2 = client.post("/v1/ai/query", json={"query": "return policy"})
        r3 = client.post("/v1/ai/query", json={"query": "headphones"})
        assert r1.status_code == 200
        assert r2.status_code == 200
        assert r3.status_code == 429
        assert "retry-after" in r3.headers
        assert metrics.snapshot().rate_limited_count == 1
    finally:
        app.dependency_overrides.clear()


def test_ai_concurrency_limit_returns_503_when_saturated() -> None:
    class SlowWrappedProvider:
        model_version = "slow-v1"

        async def generate(self, query, task, evidence):
            await asyncio.sleep(0.15)
            from app.services.ai_query import AIUsageMetrics

            return "Slow grounded reply", AIUsageMetrics(input_tokens=5, output_tokens=4)

    metrics = AIMetricsCollector()
    settings = Settings(
        ai_max_concurrency=1,
        ai_concurrency_wait_seconds=0.02,
        ai_timeout_seconds=1.0,
        ai_max_retries=0,
    )
    orch = AIQueryOrchestrator(
        settings=settings,
        retriever=InMemoryGroundedRetriever(),
        provider=SlowWrappedProvider(),
        metrics=metrics,
    )

    app.dependency_overrides[get_ai_orchestrator] = lambda: orch
    app.dependency_overrides[get_ai_metrics] = lambda: metrics
    app.dependency_overrides[get_ai_rate_limiter] = lambda: SlidingWindowRateLimiter(20, 60)

    async def run_concurrent():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
            responses = await asyncio.gather(
                ac.post("/v1/ai/query", json={"query": "headphones"}),
                ac.post("/v1/ai/query", json={"query": "desk lamp"}),
            )
            return [r.status_code for r in responses]

    try:
        statuses = asyncio.run(run_concurrent())
        assert sorted(statuses) == [200, 503]
        assert metrics.snapshot().concurrency_rejected_count == 1
    finally:
        app.dependency_overrides.clear()
