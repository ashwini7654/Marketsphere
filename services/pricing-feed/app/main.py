import re
from uuid import uuid4

from fastapi import FastAPI, Request

from app.config import get_settings
from app.routers import commissions, feeds, health, pricing, recommendations

SAFE_REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{1,128}$")


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="MarketSphere Pricing & Feed Service",
        version="0.1.0",
        description=(
            "Step 0 scaffold for pricing, commissions, bulk feeds, "
            "and recommendations / AI retrieval."
        ),
    )

    @app.middleware("http")
    async def request_id_middleware(request: Request, call_next):
        incoming = request.headers.get("x-request-id", "").strip()
        request_id = (
            incoming if incoming and SAFE_REQUEST_ID.match(incoming) else str(uuid4())
        )
        request.state.request_id = request_id
        response = await call_next(request)
        response.headers["X-Request-Id"] = request_id
        return response

    app.include_router(health.router)
    app.include_router(pricing.router)
    app.include_router(commissions.router)
    app.include_router(feeds.router)
    app.include_router(recommendations.router)

    @app.get("/", tags=["meta"])
    def root(request: Request):
        return {
            "service": settings.service_name,
            "version": "0.1.0",
            "modules": ["pricing", "commissions", "feeds", "recommendations"],
            "request_id": request.state.request_id,
        }

    return app


app = create_app()
