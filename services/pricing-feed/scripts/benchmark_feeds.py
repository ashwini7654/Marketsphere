"""Lightweight benchmark for bulk CSV feed normalization (1,500 rows)."""

import io
import time

from app.engines.feeds import process_feed_csv


def generate_bulk_csv(row_count: int = 1500) -> str:
    categories = ["electronics", "audio", "home", "lighting", "apparel", "office"]
    buf = io.StringIO()
    buf.write("sku,title,seller_id,category,price,currency,stock\n")
    for idx in range(row_count):
        cat = categories[idx % len(categories)]
        price = 19.99 + (idx % 200) * 1.25
        buf.write(
            f"NS-BM-{idx:05d},  Sample Product {idx}  ,vnd-northstar,{cat},{price:.2f},usd,{(idx % 50) + 1}\n"
        )
    return buf.getvalue()


def main() -> None:
    csv_text = generate_bulk_csv(1500)
    started = time.perf_counter()
    result = process_feed_csv(csv_text)
    elapsed_ms = (time.perf_counter() - started) * 1000.0
    rows_per_sec = result.total_rows / (elapsed_ms / 1000.0) if elapsed_ms > 0 else 0.0

    print(
        f"Benchmark complete: rows={result.total_rows} valid={result.valid_count} "
        f"errors={result.error_count} elapsed_ms={elapsed_ms:.2f} "
        f"throughput={rows_per_sec:.0f} rows/s"
    )


if __name__ == "__main__":
    main()
