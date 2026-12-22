from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app.pipeline.knowledge import (
    PipelineCheckpoint,
    TransientPipelineError,
    load_jsonl_records,
    run_knowledge_pipeline,
)

client = TestClient(app)
DATA_DIR = Path(__file__).resolve().parents[1] / "data"


def test_pipeline_sample_jsonl_dedup_empty_and_malformed() -> None:
    records, parse_errors = load_jsonl_records(DATA_DIR / "sample_knowledge.jsonl")
    assert len(parse_errors) == 1
    assert "malformed JSON" in parse_errors[0].message

    report = run_knowledge_pipeline(records, max_chunk_chars=120, overlap_chars=20)
    assert report.processed == 2
    assert report.skipped_duplicate == 1
    assert report.skipped_empty == 1
    assert report.failed == 0
    assert report.chunks_created >= 2
    assert all(len(c.embedding) == 16 for c in report.chunks)

    # Re-running with checkpoint skips already processed records
    cp = PipelineCheckpoint(
        embedding_version=report.embedding_version,
        processed_hashes=report.checkpoint_hashes,
    )
    second = run_knowledge_pipeline(records, checkpoint=cp)
    assert second.processed == 0
    assert second.skipped_checkpoint == 2


def test_pipeline_retries_transient_errors_and_isolates_partial_failures() -> None:
    records = [
        {"source_ref": "doc-1", "title": "First", "content": "Valid catalog item one."},
        {"source_ref": "doc-2", "title": "Second", "content": "Valid catalog item two."},
        {"source_ref": "doc-3", "title": "Third", "content": "Valid catalog item three."},
    ]

    calls = 0
    sleep_calls: list[float] = []

    def flaky_sink(batch):
        nonlocal calls
        calls += 1
        # First batch fails once transiently then succeeds on retry
        if batch[0].source_ref == "doc-1" and calls == 1:
            raise TransientPipelineError("rate limit 429")
        # Second batch exhausts retries (partial failure)
        if batch[0].source_ref == "doc-3":
            raise TransientPipelineError("sink unavailable")

    report = run_knowledge_pipeline(
        records,
        batch_size=2,
        max_retries=1,
        base_backoff_ms=10,
        sink_fn=flaky_sink,
        sleep_fn=sleep_calls.append,
    )
    assert report.processed == 2
    assert report.failed == 1
    assert report.retries_performed == 2
    assert len(sleep_calls) == 2
    assert "doc-1" in report.checkpoint_hashes
    assert "doc-3" not in report.checkpoint_hashes

    # HTTP endpoint check
    res = client.post(
        "/v1/recommendations/pipeline",
        json={"records": records, "checkpoint_hashes": report.checkpoint_hashes},
    )
    assert res.status_code == 200
    assert res.json()["processed"] == 1
    assert res.json()["skipped_checkpoint"] == 2
