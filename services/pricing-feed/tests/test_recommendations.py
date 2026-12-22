from fastapi.testclient import TestClient

from app.main import app
from scripts.benchmark_recommendations import run_benchmark

client = TestClient(app)


def test_product_recommendations_co_purchase_and_explanations() -> None:
    res = client.get("/v1/recommendations/products/prd-arc-headphones?limit=3")
    assert res.status_code == 200
    body = res.json()
    assert body["fallback_used"] is False
    assert body["total"] == 3
    ids = [item["product_id"] for item in body["items"]]
    assert "prd-arc-headphones" not in ids
    assert "prd-lumen-lamp" in ids
    assert all(item["reason_text"] for item in body["items"])
    assert all(item["reason_code"] for item in body["items"])


def test_personalized_user_recommendations_exclude_purchased() -> None:
    res = client.get("/v1/recommendations/users/usr-riya?limit=4")
    assert res.status_code == 200
    body = res.json()
    assert body["fallback_used"] is False
    assert body["total"] > 0
    ids = [item["product_id"] for item in body["items"]]
    assert "prd-arc-headphones" not in ids
    assert all(item["reason_code"] == "history_affinity" for item in body["items"])


def test_cold_start_fallbacks_and_trending_filter() -> None:
    unknown_user = client.get("/v1/recommendations/users/usr-new-visitor?limit=3")
    assert unknown_user.status_code == 200
    assert unknown_user.json()["fallback_used"] is True
    assert unknown_user.json()["fallback_reason"] == "cold_start_user"
    assert len(unknown_user.json()["items"]) == 3

    unknown_product = client.get("/v1/recommendations/products/prd-missing?limit=2")
    assert unknown_product.status_code == 200
    assert unknown_product.json()["fallback_used"] is True
    assert unknown_product.json()["fallback_reason"] == "unknown_product_cold_start"

    trending_home = client.get("/v1/recommendations/trending?category=home&limit=5")
    assert trending_home.status_code == 200
    items = trending_home.json()["items"]
    assert len(items) == 2
    assert all(i["category"] == "home" for i in items)


def test_invalid_inputs_rejected_by_pydantic() -> None:
    assert client.get("/v1/recommendations/trending?limit=0").status_code == 422
    assert client.get("/v1/recommendations/trending?limit=99").status_code == 422
    assert client.get("/v1/recommendations/products/bad!id$").status_code == 422


def test_recommendation_benchmark_coverage_and_latency() -> None:
    metrics = run_benchmark(iterations=200)
    assert metrics["coverage_pct"] == 100.0
    assert metrics["p95_ms"] < 25.0
