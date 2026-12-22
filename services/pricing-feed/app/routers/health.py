from datetime import datetime, timezone
import socket
from urllib.parse import urlparse

from fastapi import APIRouter, Request, Response

from app.config import get_settings
from app.schemas.health import HealthResponse, ReadinessResponse

router = APIRouter(tags=["health"])


def _probe_tcp(url: str | None, default_port: int) -> str:
    if not url:
        return "not_configured"
    parsed = urlparse(url)
    host = parsed.hostname
    if not host:
        return "unavailable"
    port = parsed.port or default_port
    try:
        with socket.create_connection((host, port), timeout=1.0):
            return "ready"
    except OSError:
        return "unavailable"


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
def ready(request: Request, response: Response) -> ReadinessResponse:
    settings = get_settings()
    db_status = _probe_tcp(settings.database_url, 5432)
    redis_status = _probe_tcp(settings.redis_url, 6379)
    checks = {
        "recommender": "ready",
        "retriever": "ready",
        "ai_provider": "ready" if settings.ai_enabled else "disabled",
        "database": db_status,
        "redis": redis_status,
        "object_storage": "not_configured",
    }
    degraded = db_status == "unavailable" or redis_status == "unavailable"
    if degraded:
        response.status_code = 503
    return ReadinessResponse(
        status="degraded" if degraded else "ready",
        service=settings.service_name,
        checks=checks,
        timestamp=datetime.now(timezone.utc),
        request_id=request.state.request_id,
    )
