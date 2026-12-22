from typing import Any

from fastapi import APIRouter, Depends, Path, Query, Request
from pydantic import BaseModel, Field

from app.engines.recommender import (
    RecommendationEngine,
    RecommendationResponse,
    get_recommendation_engine,
)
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
        description="Recommendation discovery endpoints and AI knowledge pipeline.",
        request_id=request.state.request_id,
    )


@router.get("/trending", response_model=RecommendationResponse)
def get_trending(
    category: str | None = Query(default=None, min_length=2, max_length=40),
    limit: int = Query(default=4, ge=1, le=20),
    engine: RecommendationEngine = Depends(get_recommendation_engine),
) -> RecommendationResponse:
    return engine.recommend_trending(limit=limit, category=category)


@router.get("/products/{product_id}", response_model=RecommendationResponse)
def get_product_recommendations(
    product_id: str = Path(..., min_length=2, max_length=120, pattern=r"^[A-Za-z0-9_-]+$"),
    limit: int = Query(default=4, ge=1, le=20),
    engine: RecommendationEngine = Depends(get_recommendation_engine),
) -> RecommendationResponse:
    return engine.recommend_for_product(product_id=product_id, limit=limit)


@router.get("/users/{user_id}", response_model=RecommendationResponse)
def get_user_recommendations(
    user_id: str = Path(..., min_length=2, max_length=120, pattern=r"^[A-Za-z0-9_-]+$"),
    limit: int = Query(default=4, ge=1, le=20),
    engine: RecommendationEngine = Depends(get_recommendation_engine),
) -> RecommendationResponse:
    return engine.recommend_for_user(user_id=user_id, limit=limit)


@router.post("/pipeline", response_model=PipelineRunReport)
def execute_pipeline(payload: PipelineRunPayload) -> PipelineRunReport:
    checkpoint = PipelineCheckpoint(processed_hashes=payload.checkpoint_hashes)
    return run_knowledge_pipeline(
        payload.records,
        checkpoint=checkpoint,
        batch_size=payload.batch_size,
        max_chunk_chars=payload.max_chunk_chars,
    )
