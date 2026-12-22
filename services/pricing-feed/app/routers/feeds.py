from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from app.engines.feeds import (
    FeedImportResult,
    process_feed_csv,
    process_feed_json,
)
from app.schemas.health import ModuleStatusResponse

router = APIRouter(prefix="/v1/feeds", tags=["feeds"])


class FeedImportPayload(BaseModel):
    format: Literal["csv", "json"] = "csv"
    content: str = Field(..., max_length=5_000_000)


@router.get("/status", response_model=ModuleStatusResponse)
def feeds_status(request: Request) -> ModuleStatusResponse:
    return ModuleStatusResponse(
        module="feeds",
        description="Bulk CSV/JSON catalog and price feed normalization engine.",
        request_id=request.state.request_id,
    )


@router.post("/import", response_model=FeedImportResult)
def import_feed(payload: FeedImportPayload) -> FeedImportResult:
    if payload.format == "csv":
        return process_feed_csv(payload.content)
    return process_feed_json(payload.content)
