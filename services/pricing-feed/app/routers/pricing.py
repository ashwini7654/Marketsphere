from fastapi import APIRouter, Request

from app.schemas.health import ModuleStatusResponse

router = APIRouter(prefix="/v1/pricing", tags=["pricing"])


@router.get("/status", response_model=ModuleStatusResponse)
def pricing_status(request: Request) -> ModuleStatusResponse:
    return ModuleStatusResponse(
        module="pricing",
        description="Dynamic pricing rules and evaluation boundary (Step 0 scaffold).",
        request_id=request.state.request_id,
    )
