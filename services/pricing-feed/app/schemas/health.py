from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: str
    environment: str
    timestamp: datetime
    request_id: str


class ReadinessResponse(BaseModel):
    status: Literal["ready", "degraded"] = "ready"
    service: str
    checks: dict[str, str]
    timestamp: datetime
    request_id: str


class ModuleStatusResponse(BaseModel):
    module: str
    status: Literal["scaffold"] = "scaffold"
    description: str
    request_id: str
