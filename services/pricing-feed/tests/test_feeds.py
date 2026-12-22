from decimal import Decimal
from pathlib import Path

from fastapi.testclient import TestClient

from app.engines.feeds import process_feed_csv, process_feed_json
from app.main import app

client = TestClient(app)
DATA_DIR = Path(__file__).resolve().parents[1] / "data"


def test_sample_csv_normalization_duplicates_and_row_errors() -> None:
    csv_text = (DATA_DIR / "sample_catalog.csv").read_text(encoding="utf-8")
    result = process_feed_csv(csv_text)

    assert result.total_rows == 7
    assert result.valid_count == 4
    assert result.error_count == 3
    assert result.duplicate_count == 1
    assert result.fatal_error is None

    first = result.items[0]
    assert first.sku == "NS-ARC-BLK"
    assert first.title == "Arc Wireless Headphones"
    assert first.category == "electronics"
    assert first.currency == "USD"
    # 189.005 rounds HALF_UP to 189.01
    assert first.price == Decimal("189.01")


def test_json_feed_and_malformed_syntax() -> None:
    good = process_feed_json(
        '[{"sku":"ab_12","title":"  Desk  Tray ","seller_id":"VND-1","category":"desk","price":"29.5","currency":"gbp","stock":8}]'
    )
    assert good.valid_count == 1
    assert good.items[0].sku == "AB-12"
    assert good.items[0].category == "office"
    assert good.items[0].currency == "GBP"

    bad_syntax = process_feed_json("{not valid json")
    assert bad_syntax.fatal_error is not None
    assert bad_syntax.valid_count == 0

    http_res = client.post(
        "/v1/feeds/import",
        json={"format": "csv", "content": (DATA_DIR / "sample_catalog.csv").read_text(encoding="utf-8")},
    )
    assert http_res.status_code == 200
    assert http_res.json()["duplicate_count"] == 1
