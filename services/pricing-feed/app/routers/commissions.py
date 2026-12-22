from fastapi import APIRouter, Request

from app.engines.commissions import (
    CommissionCalculationRequest,
    CommissionCalculationResult,
    calculate_commissions,
)
from app.schemas.health import ModuleStatusResponse

router = APIRouter(prefix="/v1/commissions", tags=["commissions"])


@router.get("/status", response_model=ModuleStatusResponse)
def commissions_status(request: Request) -> ModuleStatusResponse:
    return ModuleStatusResponse(
        module="commissions",
        description="Category and volume-tiered marketplace commission engine.",
        request_id=request.state.request_id,
    )


@router.post("/calculate", response_model=CommissionCalculationResult)
def calculate(payload: CommissionCalculationRequest) -> CommissionCalculationResult:
    return calculate_commissions(payload)
