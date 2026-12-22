from datetime import datetime, timezone

from fastapi import APIRouter, Request

from app.config import get_settings
from app.schemas.health import HealthResponse, ReadinessResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health(request: Request) -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        service=settings.service_name,
        environment=settings.app_env,
        timestamp=datetime.now(timezone.utc),
        request_id=request.state.request_id,
    )


@router.get("/ready", response_model=ReadinessResponse)
def ready(request: Request) -> ReadinessResponse:
    settings = get_settings()
    return ReadinessResponse(
        service=settings.service_name,
        checks={
            "recommender": "ready",
            "retriever": "ready",
            "ai_provider": "ready" if settings.ai_enabled else "disabled",
            "database": "not_configured",
            "redis": "not_configured",
            "object_storage": "not_configured",
        },
        timestamp=datetime.now(timezone.utc),
        request_id=request.state.request_id,
    )
