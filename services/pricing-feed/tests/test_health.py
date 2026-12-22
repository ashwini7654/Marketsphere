from fastapi.testclient import TestClient
import pytest

from app.main import app

client = TestClient(app)


def test_health_returns_ok_and_request_id() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    request_id = response.headers.get("x-request-id")
    assert request_id

    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "marketsphere-pricing-feed"
    assert body["request_id"] == request_id


def test_ready_preserves_incoming_request_id() -> None:
    custom_id = "py-step0-check-456"
    response = client.get("/ready", headers={"X-Request-Id": custom_id})
    assert response.status_code == 200
    assert response.headers.get("x-request-id") == custom_id

    body = response.json()
    assert body["status"] == "ready"
    assert body["request_id"] == custom_id


@pytest.mark.parametrize(
    ("path", "module"),
    [
        ("/v1/pricing/status", "pricing"),
        ("/v1/commissions/status", "commissions"),
        ("/v1/feeds/status", "feeds"),
        ("/v1/recommendations/status", "recommendations"),
    ],
)
def test_module_status_endpoints(path: str, module: str) -> None:
    response = client.get(path)
    assert response.status_code == 200
    body = response.json()
    assert body["module"] == module
    assert body["status"] == "scaffold"
    assert body["request_id"] == response.headers.get("x-request-id")
