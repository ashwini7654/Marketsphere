"""Deterministic latency and coverage benchmark for the recommendation engine."""

import statistics
import time

from app.engines.recommender import get_recommendation_engine


def run_benchmark(iterations: int = 250) -> dict[str, float | int]:
    engine = get_recommendation_engine()
    product_ids = [p.product_id for p in engine.catalog]
    latencies_ms: list[float] = []
    recommended_ids: set[str] = set()

    for i in range(iterations):
        pid = product_ids[i % len(product_ids)]
        start = time.perf_counter()
        res = engine.recommend_for_product(pid, limit=4)
        latencies_ms.append((time.perf_counter() - start) * 1000.0)
        for item in res.items:
            recommended_ids.add(item.product_id)

    latencies_ms.sort()
    p95_idx = min(len(latencies_ms) - 1, int(len(latencies_ms) * 0.95))
    coverage = len(recommended_ids) / len(product_ids)

    return {
        "iterations": iterations,
        "avg_ms": round(statistics.mean(latencies_ms), 4),
        "p95_ms": round(latencies_ms[p95_idx], 4),
        "coverage_pct": round(coverage * 100.0, 2),
    }


def main() -> None:
    metrics = run_benchmark()
    print(
        f"Recommendation benchmark: iterations={metrics['iterations']} "
        f"avg_ms={metrics['avg_ms']} p95_ms={metrics['p95_ms']} "
        f"catalog_coverage={metrics['coverage_pct']}%"
    )


if __name__ == "__main__":
    main()
