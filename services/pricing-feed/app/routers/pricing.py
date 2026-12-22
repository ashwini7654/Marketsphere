from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from app.engines.promotions import (
    CartLine,
    PromotionEvaluationResult,
    PromotionRule,
    evaluate_promotions,
)
from app.schemas.health import ModuleStatusResponse

router = APIRouter(prefix="/v1/pricing", tags=["pricing"])


class PromotionEvaluateRequest(BaseModel):
    lines: list[CartLine] = Field(default_factory=list)
    rules: list[PromotionRule] = Field(default_factory=list)


@router.get("/status", response_model=ModuleStatusResponse)
def pricing_status(request: Request) -> ModuleStatusResponse:
    return ModuleStatusResponse(
        module="pricing",
        description="Dynamic pricing and promotion rules engine.",
        request_id=request.state.request_id,
    )


@router.post("/evaluate", response_model=PromotionEvaluationResult)
def evaluate_pricing(payload: PromotionEvaluateRequest) -> PromotionEvaluationResult:
    return evaluate_promotions(payload.lines, payload.rules)
