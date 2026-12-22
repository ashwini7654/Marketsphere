import asyncio
import math
import time
from typing import Literal, Protocol

from pydantic import BaseModel, Field

from app.config import Settings
from app.engines.recommender import SYNTHETIC_CATALOG
from app.pipeline.knowledge import HashedFeatureEmbedder

DISCLAIMER_TEXT = (
    "Generated guidance based on retrieved marketplace records — "
    "verify against linked source references before taking action."
)


class AIQueryRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=600)
    task: Literal["qa", "classify", "explain_recommendation"] = "qa"
    max_sources: int = Field(default=3, ge=1, le=5)


class EvidenceRef(BaseModel):
    source_ref: str
    title: str
    snippet: str
    score: float


class AIUsageMetrics(BaseModel):
    input_tokens: int
    output_tokens: int


class AIQueryResponse(BaseModel):
    answer: str
    task: str
    is_grounded: bool
    confidence: float = Field(..., ge=0.0, le=1.0)
    source_refs: list[EvidenceRef]
    model_version: str
    fallback_used: bool
    disclaimer: str = DISCLAIMER_TEXT
    latency_ms: float
    usage: AIUsageMetrics


class AIMetricsSnapshot(BaseModel):
    total_requests: int
    succeeded: int
    fallback_count: int
    rate_limited_count: int
    concurrency_rejected_count: int
    total_input_tokens: int
    total_output_tokens: int
    avg_latency_ms: float


class AIMetricsCollector:
    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.total_requests = 0
        self.succeeded = 0
        self.fallback_count = 0
        self.rate_limited_count = 0
        self.concurrency_rejected_count = 0
        self.total_input_tokens = 0
        self.total_output_tokens = 0
        self._total_latency_ms = 0.0

    def record_success(
        self,
        latency_ms: float,
        usage: AIUsageMetrics,
        fallback_used: bool,
    ) -> None:
        self.total_requests += 1
        self.succeeded += 1
        if fallback_used:
            self.fallback_count += 1
        self.total_input_tokens += usage.input_tokens
        self.total_output_tokens += usage.output_tokens
        self._total_latency_ms += latency_ms

    def record_rate_limited(self) -> None:
        self.total_requests += 1
        self.rate_limited_count += 1

    def record_concurrency_rejected(self) -> None:
        self.total_requests += 1
        self.concurrency_rejected_count += 1

    def snapshot(self) -> AIMetricsSnapshot:
        avg = (
            round(self._total_latency_ms / self.succeeded, 2)
            if self.succeeded > 0
            else 0.0
        )
        return AIMetricsSnapshot(
            total_requests=self.total_requests,
            succeeded=self.succeeded,
            fallback_count=self.fallback_count,
            rate_limited_count=self.rate_limited_count,
            concurrency_rejected_count=self.concurrency_rejected_count,
            total_input_tokens=self.total_input_tokens,
            total_output_tokens=self.total_output_tokens,
            avg_latency_ms=avg,
        )


class ProviderTransientError(RuntimeError):
    """Raised on transient upstream model provider errors (5xx / 429)."""


class KnowledgeRetriever(Protocol):
    async def retrieve(self, query: str, limit: int) -> list[EvidenceRef]: ...


class ModelProvider(Protocol):
    model_version: str

    async def generate(
        self,
        query: str,
        task: str,
        evidence: list[EvidenceRef],
    ) -> tuple[str, AIUsageMetrics]: ...


def _estimate_tokens(text: str) -> int:
    return max(1, math.ceil(len(text) / 4))


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na > 0 and nb > 0 else 0.0


class InMemoryGroundedRetriever:
    """Async retriever backed by synthetic catalog + policy documents."""

    def __init__(self) -> None:
        self._embedder = HashedFeatureEmbedder()
        docs: list[tuple[str, str, str]] = [
            (
                f"product:{p.product_id}",
                p.title,
                f"{p.title} ({p.category}) priced at ${p.price}. Tags: {', '.join(p.tags)}. Rating {p.rating}/5.",
            )
            for p in SYNTHETIC_CATALOG
        ]
        docs.extend(
            [
                (
                    "policy:returns-30-day",
                    "30-Day Return Policy",
                    "Delivered orders can be returned within 30 days in original packaging for review and refund.",
                ),
                (
                    "policy:shipping-free-150",
                    "Free Shipping Threshold",
                    "Marketplace orders of $150 or more qualify for free standard shipping; otherwise flat $12.",
                ),
            ]
        )
        self._index = [
            (ref, title, snippet, self._embedder.embed(f"{title} {snippet}"))
            for ref, title, snippet in docs
        ]

    async def retrieve(self, query: str, limit: int = 3) -> list[EvidenceRef]:
        q_vec = self._embedder.embed(query)
        q_terms = {t for t in query.lower().split() if len(t) >= 3}

        ranked: list[EvidenceRef] = []
        for ref, title, snippet, vec in self._index:
            vec_score = max(0.0, _cosine(q_vec, vec))
            hay = f"{title} {snippet}".lower()
            lex_hits = sum(1 for t in q_terms if t in hay)
            lex_score = min(0.6, lex_hits * 0.25)
            score = round(min(1.0, 0.55 * vec_score + lex_score), 4)
            if score >= 0.15:
                ranked.append(
                    EvidenceRef(
                        source_ref=ref,
                        title=title,
                        snippet=snippet,
                        score=score,
                    )
                )

        ranked.sort(key=lambda e: (e.score, e.source_ref), reverse=True)
        return ranked[:limit]


class DeterministicMockModelProvider:
    """Deterministic zero-network fallback provider."""

    def __init__(self, model_version: str = "deterministic-mock-v1") -> None:
        self.model_version = model_version

    async def generate(
        self,
        query: str,
        task: str,
        evidence: list[EvidenceRef],
    ) -> tuple[str, AIUsageMetrics]:
        if task == "classify":
            q = query.lower()
            if any(k in q for k in ("return", "refund", "damaged")):
                label = "returns_and_refunds"
            elif any(k in q for k in ("ship", "delivery", "track")):
                label = "shipping_and_tracking"
            elif any(k in q for k in ("price", "discount", "coupon")):
                label = "pricing_and_promotions"
            else:
                label = "product_discovery"
            answer = f"Suggested intent classification: {label}."
        elif not evidence:
            answer = (
                "No closely matching catalog or policy records were retrieved for this query. "
                "Try referencing a product name, category, or policy topic."
            )
        elif task == "explain_recommendation":
            top = evidence[0]
            answer = f"Recommended candidate based on retrieved catalog record '{top.title}': {top.snippet}"
        else:
            joined = "; ".join(f"{e.title} ({e.snippet})" for e in evidence[:2])
            answer = f"Based on retrieved marketplace records: {joined}"

        usage = AIUsageMetrics(
            input_tokens=_estimate_tokens(
                query + " " + " ".join(e.snippet for e in evidence)
            ),
            output_tokens=_estimate_tokens(answer),
        )
        return answer, usage


class AIQueryOrchestrator:
    """Orchestrates grounded retrieval, retries, timeouts, bounded concurrency, and fallback."""

    def __init__(
        self,
        settings: Settings,
        retriever: KnowledgeRetriever,
        provider: ModelProvider,
        fallback_provider: ModelProvider | None = None,
        metrics: AIMetricsCollector | None = None,
    ) -> None:
        self.settings = settings
        self.retriever = retriever
        self.provider = provider
        self.fallback_provider = fallback_provider or DeterministicMockModelProvider()
        self.metrics = metrics or AIMetricsCollector()
        self._semaphore = asyncio.Semaphore(settings.ai_max_concurrency)

    async def execute(
        self,
        request: AIQueryRequest,
        metrics: AIMetricsCollector | None = None,
    ) -> AIQueryResponse:
        started = time.perf_counter()
        active_metrics = metrics or self.metrics

        try:
            await asyncio.wait_for(
                self._semaphore.acquire(),
                timeout=self.settings.ai_concurrency_wait_seconds,
            )
        except TimeoutError:
            active_metrics.record_concurrency_rejected()
            raise

        try:
            evidence = await self.retriever.retrieve(request.query, request.max_sources)
            fallback_used = False
            answer = ""
            usage = AIUsageMetrics(input_tokens=0, output_tokens=0)
            model_version = self.provider.model_version

            last_err: Exception | None = None
            for attempt in range(self.settings.ai_max_retries + 1):
                try:
                    answer, usage = await asyncio.wait_for(
                        self.provider.generate(request.query, request.task, evidence),
                        timeout=self.settings.ai_timeout_seconds,
                    )
                    last_err = None
                    break
                except (TimeoutError, ProviderTransientError) as exc:
                    last_err = exc
                    if attempt < self.settings.ai_max_retries:
                        backoff = min(
                            self.settings.ai_retry_backoff_seconds * (2**attempt),
                            0.5,
                        )
                        await asyncio.sleep(backoff)

            if last_err is not None:
                fallback_used = True
                answer, usage = await self.fallback_provider.generate(
                    request.query, request.task, evidence
                )
                model_version = self.fallback_provider.model_version

            is_grounded = len(evidence) > 0
            base_conf = evidence[0].score if is_grounded else 0.25
            confidence = round(
                max(0.1, min(0.98, base_conf * (0.75 if fallback_used else 1.0))),
                2,
            )
            latency_ms = round((time.perf_counter() - started) * 1000.0, 2)

            active_metrics.record_success(
                latency_ms=latency_ms,
                usage=usage,
                fallback_used=fallback_used,
            )

            return AIQueryResponse(
                answer=answer,
                task=request.task,
                is_grounded=is_grounded,
                confidence=confidence,
                source_refs=evidence,
                model_version=model_version,
                fallback_used=fallback_used,
                latency_ms=latency_ms,
                usage=usage,
            )
        finally:
            self._semaphore.release()
