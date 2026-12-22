from fastapi import APIRouter, Request

from app.schemas.health import ModuleStatusResponse

router = APIRouter(prefix="/v1/recommendations", tags=["recommendations"])


@router.get("/status", response_model=ModuleStatusResponse)
def recommendations_status(request: Request) -> ModuleStatusResponse:
    return ModuleStatusResponse(
        module="recommendations",
        description="Recommendations and AI retrieval boundary (Step 0 scaffold).",
        request_id=request.state.request_id,
    )
