import hashlib
import json
import math
import re
import time
from pathlib import Path
from typing import Any, Callable, Literal, Protocol

from pydantic import BaseModel, Field, ValidationError

DEFAULT_EMBEDDING_VERSION = "py-hash-v1-16d"
DEFAULT_EMBEDDING_DIMENSIONS = 16
CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
WS_RE = re.compile(r"\s+")


class KnowledgeRecord(BaseModel):
    source_ref: str = Field(..., min_length=1, max_length=160)
    record_type: Literal["catalog", "policy", "faq"] = "catalog"
    title: str = Field(..., min_length=1, max_length=200)
    content: str = Field(default="")
    category: str | None = None
    seller_id: str | None = None
    role_scope: Literal["public", "customer", "seller", "admin"] = "public"
    updated_at: str | None = None


class KnowledgeChunk(BaseModel):
    chunk_id: str
    source_ref: str
    record_type: str
    chunk_index: int
    content: str
    content_hash: str
    embedding_version: str
    embedding: list[float]
    role_scope: str
    seller_id: str | None = None


class PipelineCheckpoint(BaseModel):
    embedding_version: str = DEFAULT_EMBEDDING_VERSION
    processed_hashes: dict[str, str] = Field(default_factory=dict)  # source_ref -> content_hash

    @classmethod
    def load(cls, path: Path) -> "PipelineCheckpoint":
        if not path.exists():
            return cls()
        data = json.loads(path.read_text(encoding="utf-8"))
        return cls.model_validate(data)

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(self.model_dump_json(indent=2), encoding="utf-8")


class PipelineErrorEntry(BaseModel):
    source_ref: str | None = None
    stage: str
    message: str


class PipelineRunReport(BaseModel):
    total_input: int
    processed: int
    skipped_duplicate: int
    skipped_checkpoint: int
    skipped_empty: int
    failed: int
    chunks_created: int
    retries_performed: int
    embedding_version: str
    checkpoint_hashes: dict[str, str]
    chunks: list[KnowledgeChunk]
    errors: list[PipelineErrorEntry]


class EmbeddingGenerator(Protocol):
    version: str
    dimensions: int

    def embed(self, text: str) -> list[float]: ...


class HashedFeatureEmbedder:
    """Deterministic, zero-network L2-normalized embedding generator for local/CI runs."""

    def __init__(
        self,
        dimensions: int = DEFAULT_EMBEDDING_DIMENSIONS,
        version: str = DEFAULT_EMBEDDING_VERSION,
    ) -> None:
        self.dimensions = dimensions
        self.version = version

    def embed(self, text: str) -> list[float]:
        vec = [0.0] * self.dimensions
        tokens = [t for t in re.split(r"[^a-z0-9]+", text.lower()) if len(t) >= 2]
        if not tokens:
            vec[0] = 1.0
            return vec

        for token in tokens:
            digest = hashlib.sha256(token.encode("utf-8")).digest()
            idx = digest[0] % self.dimensions
            sign = 1.0 if digest[1] % 2 == 0 else -1.0
            vec[idx] += sign

        norm = math.sqrt(sum(v * v for v in vec))
        if norm == 0.0:
            vec[0] = 1.0
            return vec
        return [round(v / norm, 6) for v in vec]


def normalize_text(text: str) -> str:
    cleaned = CONTROL_CHARS_RE.sub(" ", text)
    return WS_RE.sub(" ", cleaned).strip()


def compute_content_hash(title: str, content: str) -> str:
    payload = f"{normalize_text(title)}\n{normalize_text(content)}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def chunk_text(
    text: str,
    max_chunk_chars: int = 240,
    overlap_chars: int = 40,
) -> list[str]:
    normalized = normalize_text(text)
    if not normalized:
        return []
    if len(normalized) <= max_chunk_chars:
        return [normalized]

    chunks: list[str] = []
    start = 0
    while start < len(normalized):
        end = min(start + max_chunk_chars, len(normalized))
        piece = normalized[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= len(normalized):
            break
        start = max(start + 1, end - overlap_chars)
    return chunks


class TransientPipelineError(RuntimeError):
    """Raised by transient sinks/throttling to trigger bounded backoff retries."""


def _process_batch_with_retry(
    batch: list[KnowledgeChunk],
    sink_fn: Callable[[list[KnowledgeChunk]], None] | None,
    max_retries: int,
    base_backoff_ms: int,
    sleep_fn: Callable[[float], None],
) -> tuple[bool, int, str | None]:
    if sink_fn is None or not batch:
        return True, 0, None

    retries = 0
    for attempt in range(max_retries + 1):
        try:
            sink_fn(batch)
            return True, retries, None
        except TransientPipelineError as exc:
            if attempt >= max_retries:
                return False, retries, str(exc)
            retries += 1
            delay_ms = min(base_backoff_ms * (2**attempt), 500)
            sleep_fn(delay_ms / 1000.0)
        except Exception as exc:  # pragma: no cover - defensive guard
            return False, retries, str(exc)
    return False, retries, "exhausted retries"


def run_knowledge_pipeline(
    raw_records: list[Any],
    *,
    checkpoint: PipelineCheckpoint | None = None,
    embedder: EmbeddingGenerator | None = None,
    batch_size: int = 10,
    max_chunk_chars: int = 240,
    overlap_chars: int = 40,
    max_retries: int = 2,
    base_backoff_ms: int = 20,
    sink_fn: Callable[[list[KnowledgeChunk]], None] | None = None,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> PipelineRunReport:
    """
    Execute the reproducible catalog/policy AI knowledge pipeline.

    Handles validation, normalization, content-hash deduplication, checkpoint
    resumption, overlapping chunking, deterministic embeddings, batch retries
    with bounded exponential backoff, and partial failure isolation.
    """
    active_embedder = embedder or HashedFeatureEmbedder()
    active_checkpoint = checkpoint or PipelineCheckpoint(
        embedding_version=active_embedder.version
    )
    processed_hashes = dict(active_checkpoint.processed_hashes)

    seen_in_run: set[str] = set()
    checkpoint_hash_values: set[str] = (
        set(processed_hashes.values())
        if active_checkpoint.embedding_version == active_embedder.version
        else set()
    )
    staged_records: list[tuple[KnowledgeRecord, str, list[KnowledgeChunk]]] = []
    errors: list[PipelineErrorEntry] = []

    skipped_duplicate = 0
    skipped_checkpoint = 0
    skipped_empty = 0
    failed = 0

    for raw in raw_records:
        if not isinstance(raw, dict):
            failed += 1
            errors.append(
                PipelineErrorEntry(
                    stage="ingest",
                    message="record must be a JSON object",
                )
            )
            continue

        try:
            record = KnowledgeRecord.model_validate(raw)
        except ValidationError as exc:
            failed += 1
            ref = raw.get("source_ref") if isinstance(raw.get("source_ref"), str) else None
            errors.append(
                PipelineErrorEntry(
                    source_ref=ref,
                    stage="validate",
                    message=exc.errors()[0]["msg"] if exc.errors() else "invalid record",
                )
            )
            continue

        cleaned_content = normalize_text(record.content)
        if not cleaned_content:
            skipped_empty += 1
            continue

        content_hash = compute_content_hash(record.title, cleaned_content)

        if content_hash in seen_in_run:
            skipped_duplicate += 1
            continue

        if (
            active_checkpoint.embedding_version == active_embedder.version
            and (
                processed_hashes.get(record.source_ref) == content_hash
                or content_hash in checkpoint_hash_values
            )
        ):
            seen_in_run.add(content_hash)
            skipped_checkpoint += 1
            continue

        seen_in_run.add(content_hash)

        text_chunks = chunk_text(
            cleaned_content,
            max_chunk_chars=max_chunk_chars,
            overlap_chars=overlap_chars,
        )
        chunks = [
            KnowledgeChunk(
                chunk_id=f"{record.source_ref}:{content_hash[:8]}:{idx}",
                source_ref=record.source_ref,
                record_type=record.record_type,
                chunk_index=idx,
                content=chunk,
                content_hash=content_hash,
                embedding_version=active_embedder.version,
                embedding=active_embedder.embed(chunk),
                role_scope=record.role_scope,
                seller_id=record.seller_id,
            )
            for idx, chunk in enumerate(text_chunks)
        ]
        staged_records.append((record, content_hash, chunks))

    # Process in batches with bounded exponential backoff retries.
    emitted_chunks: list[KnowledgeChunk] = []
    processed = 0
    retries_performed = 0
    step = max(1, batch_size)

    for start in range(0, len(staged_records), step):
        batch_entries = staged_records[start : start + step]
        batch_chunks = [c for _, _, cs in batch_entries for c in cs]
        ok, retries, err_msg = _process_batch_with_retry(
            batch_chunks,
            sink_fn=sink_fn,
            max_retries=max_retries,
            base_backoff_ms=base_backoff_ms,
            sleep_fn=sleep_fn,
        )
        retries_performed += retries

        if ok:
            emitted_chunks.extend(batch_chunks)
            for rec, h, _ in batch_entries:
                processed_hashes[rec.source_ref] = h
                processed += 1
        else:
            failed += len(batch_entries)
            for rec, _, _ in batch_entries:
                errors.append(
                    PipelineErrorEntry(
                        source_ref=rec.source_ref,
                        stage="sink",
                        message=err_msg or "batch sink failure",
                    )
                )

    return PipelineRunReport(
        total_input=len(raw_records),
        processed=processed,
        skipped_duplicate=skipped_duplicate,
        skipped_checkpoint=skipped_checkpoint,
        skipped_empty=skipped_empty,
        failed=failed,
        chunks_created=len(emitted_chunks),
        retries_performed=retries_performed,
        embedding_version=active_embedder.version,
        checkpoint_hashes=processed_hashes,
        chunks=emitted_chunks,
        errors=errors,
    )


def load_jsonl_records(path: Path) -> tuple[list[Any], list[PipelineErrorEntry]]:
    """Read a JSONL file gracefully, capturing malformed lines without crashing."""
    records: list[Any] = []
    errors: list[PipelineErrorEntry] = []

    if not path.exists():
        return records, [
            PipelineErrorEntry(stage="read", message=f"file not found: {path.name}")
        ]

    for lineno, raw_line in enumerate(
        path.read_text(encoding="utf-8").splitlines(), start=1
    ):
        line = raw_line.strip()
        if not line:
            continue
        try:
            records.append(json.loads(line))
        except json.JSONDecodeError as exc:
            errors.append(
                PipelineErrorEntry(
                    stage="parse_jsonl",
                    message=f"line {lineno}: malformed JSON ({exc.msg})",
                )
            )
    return records, errors
