# Assessment 05 — Python Pricing, Commissions, Bulk Feed & AI Pipeline

Branch: `feat/assessment-05-python-pricing-feed`

## Overview

Assessment 05 implements the standalone Python 3 / Pydantic / FastAPI pricing, commission, bulk feed normalization, and reproducible AI knowledge pipeline under `services/pricing-feed/`. Every engine can run as a **Python library**, **CLI**, or **FastAPI HTTP endpoint**.

## Engines & Endpoints

| Module | Library Entry | HTTP Endpoint | Capabilities |
| --- | --- | --- | --- |
| Promotions | `app.engines.promotions.evaluate_promotions` | `POST /v1/pricing/evaluate` | `percentage`, `fixed_amount`, `buy_x_get_y`, min subtotal, category/seller scoping, stackability & priority, `Decimal` `ROUND_HALF_UP` |
| Commissions | `app.engines.commissions.calculate_commissions` | `POST /v1/commissions/calculate` | Category rates (`electronics`, `home`, `apparel`, `office`), volume tiers (`standard`, `growth`, `enterprise`), platform fee, net seller payout |
| Bulk Feeds | `app.engines.feeds.process_feed_csv` / `process_feed_json` | `POST /v1/feeds/import` | Whitespace/SKU/category/currency normalization, duplicate SKU detection, per-row validation errors without failing the batch |
| AI Knowledge Pipeline | `app.pipeline.knowledge.run_knowledge_pipeline` | `POST /v1/recommendations/pipeline` | Typed ingestion, normalization, content-hash deduplication, overlapping chunking, deterministic embeddings, checkpoint resumption, bounded backoff retries, partial-failure isolation |

## Sample Data & Provenance

Synthetic, non-PII sample datasets are versioned under `services/pricing-feed/data/`:

- [sample_catalog.csv](../services/pricing-feed/data/sample_catalog.csv) — 7 rows exercising whitespace cleanup, SKU canonicalization (`ns_arc_blk` -> `NS-ARC-BLK`), category aliasing (`audio` -> `electronics`, `lighting` -> `home`, `clothing` -> `apparel`, `tech` -> `electronics`), `ROUND_HALF_UP` (`189.005` -> `189.01`), duplicate SKU detection, negative price rejection, and unknown category rejection.
- [sample_knowledge.jsonl](../services/pricing-feed/data/sample_knowledge.jsonl) — 5 lines exercising catalog & policy ingestion, duplicate content-hash skipping, empty-content skipping, and malformed JSON line recovery.

### Example Transformation

Input CSV row:
```text
  ns_arc_blk ,  Arc   Wireless Headphones ,vnd-northstar,audio,189.005,usd,28
```
Normalized output:
```json
{
  "row_number": 1,
  "sku": "NS-ARC-BLK",
  "title": "Arc Wireless Headphones",
  "seller_id": "vnd-northstar",
  "category": "electronics",
  "price": "189.01",
  "currency": "USD",
  "stock": 28
}
```

## AI Pipeline Transformation Steps

1. **JSONL Parse / Ingest:** Captures malformed JSON lines without aborting the file (`load_jsonl_records`).
2. **Validate:** Strict Pydantic `KnowledgeRecord` validation.
3. **Normalize:** Strips control characters and collapses whitespace.
4. **Deduplicate & Resume:** SHA-256 `content_hash` skips duplicates in-batch and records already stored in `PipelineCheckpoint` with the matching `embedding_version`.
5. **Chunk & Embed:** Overlapping character chunks (`chunk_text`) embedded with mockable `EmbeddingGenerator` (`HashedFeatureEmbedder`, 16-d L2-normalized vectors).
6. **Batch Sink & Retry:** Bounded exponential backoff retries on `TransientPipelineError`; failed batches are isolated without corrupting checkpoints for succeeded batches.
7. **Structured Report:** Returns `processed`, `skipped_duplicate`, `skipped_checkpoint`, `skipped_empty`, `failed`, `chunks_created`, `retries_performed`, `checkpoint_hashes`, and `errors`.

## Limitations

- `HashedFeatureEmbedder` is deterministic and local-only (great for tests/CI); swap in a real embedding API behind the `EmbeddingGenerator` protocol for semantic recall in production.
- CSV/JSON feeds are processed in-memory; for multi-million-row files, stream batches from object storage.
- Currency normalization validates ISO-4217 codes (`USD`, `EUR`, `GBP`, `CAD`, `INR`) without performing FX conversion.

## Running Tests, CLI & Benchmark

```bash
cd services/pricing-feed

# Run pytest suite (Windows PowerShell)
.venv\Scripts\python.exe -m pytest

# Run 1,500-row bulk feed benchmark
.venv\Scripts\python.exe -m scripts.benchmark_feeds

# CLI examples
.venv\Scripts\python.exe -m scripts.run_cli normalize-feed data/sample_catalog.csv --format csv
.venv\Scripts\python.exe -m scripts.run_cli run-pipeline data/sample_knowledge.jsonl --checkpoint .tmp_checkpoint.json
```
