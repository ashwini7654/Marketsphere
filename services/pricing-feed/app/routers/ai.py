from functools import lru_cache

from fastapi import APIRouter, Depends, HTTPException, Request

from app.config import get_settings
from app.services.ai_query import (
    AIMetricsCollector,
    AIMetricsSnapshot,
    AIQueryOrchestrator,
    AIQueryRequest,
    AIQueryResponse,
    DeterministicMockModelProvider,
    InMemoryGroundedRetriever,
)
from app.services.rate_limit import SlidingWindowRateLimiter

router = APIRouter(prefix="/v1/ai", tags=["ai"])


@lru_cache
def get_ai_metrics() -> AIMetricsCollector:
    return AIMetricsCollector()


@lru_cache
def get_ai_rate_limiter() -> SlidingWindowRateLimiter:
    settings = get_settings()
    return SlidingWindowRateLimiter(
        max_requests=settings.ai_rate_limit_max,
        window_seconds=settings.ai_rate_limit_window_seconds,
    )


@lru_cache
def get_ai_orchestrator() -> AIQueryOrchestrator:
    settings = get_settings()
    provider = DeterministicMockModelProvider(model_version=settings.ai_model_version)
    return AIQueryOrchestrator(
        settings=settings,
        retriever=InMemoryGroundedRetriever(),
        provider=provider,
        fallback_provider=provider,
        metrics=get_ai_metrics(),
    )


@router.post("/query", response_model=AIQueryResponse)
async def ai_query(
    payload: AIQueryRequest,
    request: Request,
    orchestrator: AIQueryOrchestrator = Depends(get_ai_orchestrator),
    limiter: SlidingWindowRateLimiter = Depends(get_ai_rate_limiter),
    metrics: AIMetricsCollector = Depends(get_ai_metrics),
) -> AIQueryResponse:
    settings = get_settings()
    if not settings.ai_enabled:
        raise HTTPException(
            status_code=503,
            detail="AI query service is currently disabled.",
        )

    client_key = request.client.host if request.client else "unknown"
    allowed, retry_after = limiter.check(client_key)
    if not allowed:
        metrics.record_rate_limited()
        raise HTTPException(
            status_code=429,
            detail="Rate limit exceeded. Please retry shortly.",
            headers={"Retry-After": str(retry_after)},
        )

    try:
        return await orchestrator.execute(payload, metrics=metrics)
    except TimeoutError:
        raise HTTPException(
            status_code=503,
            detail="AI service is busy. Please retry shortly.",
        )


@router.get("/metrics", response_model=AIMetricsSnapshot)
def ai_metrics(
    metrics: AIMetricsCollector = Depends(get_ai_metrics),
) -> AIMetricsSnapshot:
    return metrics.snapshot()
