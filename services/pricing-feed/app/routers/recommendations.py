from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from app.pipeline.knowledge import (
    PipelineCheckpoint,
    PipelineRunReport,
    run_knowledge_pipeline,
)
from app.schemas.health import ModuleStatusResponse

router = APIRouter(prefix="/v1/recommendations", tags=["recommendations"])


class PipelineRunPayload(BaseModel):
    records: list[Any] = Field(default_factory=list)
    checkpoint_hashes: dict[str, str] = Field(default_factory=dict)
    batch_size: int = Field(default=10, ge=1, le=200)
    max_chunk_chars: int = Field(default=240, ge=60, le=2000)


@router.get("/status", response_model=ModuleStatusResponse)
def recommendations_status(request: Request) -> ModuleStatusResponse:
    return ModuleStatusResponse(
        module="recommendations",
        description="AI data preparation, knowledge chunking, and embedding pipeline.",
        request_id=request.state.request_id,
    )


@router.post("/pipeline", response_model=PipelineRunReport)
def execute_pipeline(payload: PipelineRunPayload) -> PipelineRunReport:
    checkpoint = PipelineCheckpoint(processed_hashes=payload.checkpoint_hashes)
    return run_knowledge_pipeline(
        payload.records,
        checkpoint=checkpoint,
        batch_size=payload.batch_size,
        max_chunk_chars=payload.max_chunk_chars,
    )
