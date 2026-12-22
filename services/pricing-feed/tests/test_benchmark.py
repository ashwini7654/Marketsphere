import time

from app.engines.feeds import process_feed_csv
from scripts.benchmark_feeds import generate_bulk_csv


def test_bulk_feed_benchmark_1200_rows() -> None:
    csv_text = generate_bulk_csv(1200)
    started = time.perf_counter()
    result = process_feed_csv(csv_text)
    elapsed_s = time.perf_counter() - started

    assert result.total_rows == 1200
    assert result.valid_count == 1200
    assert result.error_count == 0
    assert elapsed_s < 5.0
