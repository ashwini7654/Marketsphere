from fastapi import APIRouter, Request

from app.schemas.health import ModuleStatusResponse

router = APIRouter(prefix="/v1/commissions", tags=["commissions"])


@router.get("/status", response_model=ModuleStatusResponse)
def commissions_status(request: Request) -> ModuleStatusResponse:
    return ModuleStatusResponse(
        module="commissions",
        description="Marketplace commission and vendor fee boundary (Step 0 scaffold).",
        request_id=request.state.request_id,
    )
