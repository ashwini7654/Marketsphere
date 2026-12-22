from fastapi import APIRouter, Request

from app.schemas.health import ModuleStatusResponse

router = APIRouter(prefix="/v1/feeds", tags=["feeds"])


@router.get("/status", response_model=ModuleStatusResponse)
def feeds_status(request: Request) -> ModuleStatusResponse:
    return ModuleStatusResponse(
        module="feeds",
        description="Bulk catalog and inventory feed boundary (Step 0 scaffold).",
        request_id=request.state.request_id,
    )
