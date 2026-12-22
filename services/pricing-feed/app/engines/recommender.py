from collections import Counter
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field


class CatalogProduct(BaseModel):
    product_id: str
    title: str
    category: str
    seller_id: str
    price: Decimal
    tags: list[str]
    rating: float
    popularity_score: float


class UserHistory(BaseModel):
    user_id: str
    purchased: list[str] = Field(default_factory=list)
    viewed: list[str] = Field(default_factory=list)


class RecommendationItem(BaseModel):
    product_id: str
    title: str
    category: str
    seller_id: str
    price: Decimal
    score: float
    reason_code: Literal[
        "co_purchased",
        "similar_category_and_tags",
        "history_affinity",
        "trending_fallback",
    ]
    reason_text: str


class RecommendationResponse(BaseModel):
    context: str
    target_id: str | None = None
    fallback_used: bool
    fallback_reason: str | None = None
    items: list[RecommendationItem]
    total: int


# Synthetic deterministic dataset (no PII)
SYNTHETIC_CATALOG: list[CatalogProduct] = [
    CatalogProduct(
        product_id="prd-arc-headphones",
        title="Arc Wireless Headphones",
        category="electronics",
        seller_id="vnd-northstar",
        price=Decimal("189.00"),
        tags=["audio", "wireless", "desk", "commute", "anc"],
        rating=4.7,
        popularity_score=94.0,
    ),
    CatalogProduct(
        product_id="prd-grid-dock",
        title="Grid 9-Port USB-C Dock",
        category="electronics",
        seller_id="vnd-northstar",
        price=Decimal("149.00"),
        tags=["usb-c", "desk", "workspace", "laptop", "hub"],
        rating=4.5,
        popularity_score=88.0,
    ),
    CatalogProduct(
        product_id="prd-key-mech",
        title="Tactile 75 Mechanical Keyboard",
        category="office",
        seller_id="vnd-northstar",
        price=Decimal("139.00"),
        tags=["keyboard", "wireless", "desk", "workspace", "tactile"],
        rating=4.6,
        popularity_score=82.0,
    ),
    CatalogProduct(
        product_id="prd-stand-riser",
        title="Walnut Monitor Shelf",
        category="office",
        seller_id="vnd-northstar",
        price=Decimal("165.00"),
        tags=["wood", "desk", "workspace", "ergonomic", "monitor"],
        rating=4.8,
        popularity_score=85.0,
    ),
    CatalogProduct(
        product_id="prd-lumen-lamp",
        title="Lumen Desk Task Lamp",
        category="home",
        seller_id="vnd-atelier",
        price=Decimal("94.00"),
        tags=["lighting", "desk", "workspace", "minimal", "dimming"],
        rating=4.8,
        popularity_score=90.0,
    ),
    CatalogProduct(
        product_id="prd-pour-kettle",
        title="Precision Gooseneck Kettle",
        category="home",
        seller_id="vnd-atelier",
        price=Decimal("129.00"),
        tags=["coffee", "kitchen", "minimal", "stainless"],
        rating=4.9,
        popularity_score=96.0,
    ),
    CatalogProduct(
        product_id="prd-merino-crew",
        title="Merino Everyday Crewneck",
        category="apparel",
        seller_id="vnd-fieldline",
        price=Decimal("118.00"),
        tags=["wool", "commute", "layering", "minimal"],
        rating=4.6,
        popularity_score=79.0,
    ),
    CatalogProduct(
        product_id="prd-canvas-tote",
        title="Waxed Commuter Tote",
        category="apparel",
        seller_id="vnd-fieldline",
        price=Decimal("89.00"),
        tags=["bag", "commute", "laptop", "weatherproof"],
        rating=4.7,
        popularity_score=87.0,
    ),
]

SYNTHETIC_BASKETS: list[list[str]] = [
    ["prd-arc-headphones", "prd-grid-dock", "prd-lumen-lamp"],
    ["prd-arc-headphones", "prd-canvas-tote"],
    ["prd-arc-headphones", "prd-lumen-lamp"],
    ["prd-grid-dock", "prd-stand-riser", "prd-key-mech"],
    ["prd-stand-riser", "prd-lumen-lamp", "prd-key-mech"],
    ["prd-pour-kettle", "prd-lumen-lamp"],
    ["prd-merino-crew", "prd-canvas-tote"],
    ["prd-arc-headphones", "prd-key-mech"],
]

SYNTHETIC_USERS: dict[str, UserHistory] = {
    "usr-riya": UserHistory(
        user_id="usr-riya",
        purchased=["prd-arc-headphones"],
        viewed=["prd-lumen-lamp", "prd-canvas-tote"],
    ),
    "usr-daniel": UserHistory(
        user_id="usr-daniel",
        purchased=["prd-pour-kettle"],
        viewed=["prd-lumen-lamp"],
    ),
    "usr-maya": UserHistory(
        user_id="usr-maya",
        purchased=["prd-stand-riser", "prd-grid-dock"],
        viewed=["prd-key-mech"],
    ),
    "usr-liam": UserHistory(
        user_id="usr-liam",
        purchased=["prd-canvas-tote"],
        viewed=["prd-merino-crew", "prd-arc-headphones"],
    ),
}


def _jaccard_similarity(tags_a: set[str], tags_b: set[str]) -> float:
    if not tags_a or not tags_b:
        return 0.0
    union = tags_a | tags_b
    return len(tags_a & tags_b) / len(union)


class RecommendationEngine:
    """Deterministic item-based, co-purchase, and trending recommendation engine."""

    def __init__(
        self,
        catalog: list[CatalogProduct] | None = None,
        baskets: list[list[str]] | None = None,
        users: dict[str, UserHistory] | None = None,
    ) -> None:
        self.catalog = catalog if catalog is not None else SYNTHETIC_CATALOG
        self.baskets = baskets if baskets is not None else SYNTHETIC_BASKETS
        self.users = users if users is not None else SYNTHETIC_USERS
        self._by_id: dict[str, CatalogProduct] = {p.product_id: p for p in self.catalog}
        self._co_purchase: dict[str, Counter[str]] = self._build_co_purchase_index()

    def _build_co_purchase_index(self) -> dict[str, Counter[str]]:
        index: dict[str, Counter[str]] = {p.product_id: Counter() for p in self.catalog}
        for basket in self.baskets:
            unique = [pid for pid in dict.fromkeys(basket) if pid in self._by_id]
            for a in unique:
                for b in unique:
                    if a != b:
                        index[a][b] += 1
        return index

    def _to_item(
        self,
        product: CatalogProduct,
        score: float,
        reason_code: Literal[
            "co_purchased",
            "similar_category_and_tags",
            "history_affinity",
            "trending_fallback",
        ],
        reason_text: str,
    ) -> RecommendationItem:
        return RecommendationItem(
            product_id=product.product_id,
            title=product.title,
            category=product.category,
            seller_id=product.seller_id,
            price=product.price,
            score=round(score, 4),
            reason_code=reason_code,
            reason_text=reason_text,
        )

    def recommend_trending(
        self,
        limit: int = 4,
        category: str | None = None,
        exclude_ids: set[str] | None = None,
        context: str = "trending",
        fallback_used: bool = False,
        fallback_reason: str | None = None,
        target_id: str | None = None,
    ) -> RecommendationResponse:
        excluded = exclude_ids or set()
        cat_filter = category.strip().lower() if category else None

        candidates = [
            p
            for p in self.catalog
            if p.product_id not in excluded
            and (cat_filter is None or p.category.lower() == cat_filter)
        ]
        candidates.sort(
            key=lambda p: (
                p.popularity_score * 0.7 + (p.rating * 20.0) * 0.3,
                p.product_id,
            ),
            reverse=True,
        )

        items = [
            self._to_item(
                p,
                score=round(p.popularity_score * 0.7 + (p.rating * 20.0) * 0.3, 2) / 100.0,
                reason_code="trending_fallback",
                reason_text=(
                    f"Popular in {p.category} (rating {p.rating:.1f}/5)"
                    if not fallback_used
                    else f"Cold-start trending pick in {p.category} (rating {p.rating:.1f}/5)"
                ),
            )
            for p in candidates[:limit]
        ]

        return RecommendationResponse(
            context=context,
            target_id=target_id,
            fallback_used=fallback_used,
            fallback_reason=fallback_reason,
            items=items,
            total=len(items),
        )

    def recommend_for_product(
        self,
        product_id: str,
        limit: int = 4,
    ) -> RecommendationResponse:
        source = self._by_id.get(product_id)
        if source is None:
            return self.recommend_trending(
                limit=limit,
                context="product",
                target_id=product_id,
                fallback_used=True,
                fallback_reason="unknown_product_cold_start",
            )

        source_tags = set(source.tags)
        co_counts = self._co_purchase.get(product_id, Counter())
        max_co = max(co_counts.values(), default=0)

        scored: list[RecommendationItem] = []
        for candidate in self.catalog:
            if candidate.product_id == product_id:
                continue
            co_freq = co_counts.get(candidate.product_id, 0)
            co_score = (co_freq / max_co) if max_co > 0 else 0.0
            cat_bonus = 0.35 if candidate.category == source.category else 0.0
            tag_sim = _jaccard_similarity(source_tags, set(candidate.tags))
            sim_score = min(1.0, cat_bonus + tag_sim * 0.65)
            combined = 0.6 * co_score + 0.4 * sim_score

            if combined <= 0:
                continue

            if co_freq > 0 and co_score >= sim_score * 0.7:
                reason_code: Literal[
                    "co_purchased", "similar_category_and_tags"
                ] = "co_purchased"
                reason_text = (
                    f"Frequently bought with {source.title} ({co_freq} orders)"
                )
            else:
                shared = sorted(source_tags & set(candidate.tags))
                shared_note = f": {', '.join(shared[:2])}" if shared else ""
                reason_code = "similar_category_and_tags"
                reason_text = f"Similar attributes to {source.title}{shared_note}"

            scored.append(self._to_item(candidate, combined, reason_code, reason_text))

        scored.sort(key=lambda item: (item.score, item.product_id), reverse=True)
        selected = scored[:limit]

        if not selected:
            return self.recommend_trending(
                limit=limit,
                exclude_ids={product_id},
                context="product",
                target_id=product_id,
                fallback_used=True,
                fallback_reason="no_related_items",
            )

        return RecommendationResponse(
            context="product",
            target_id=product_id,
            fallback_used=False,
            items=selected,
            total=len(selected),
        )

    def recommend_for_user(
        self,
        user_id: str,
        limit: int = 4,
    ) -> RecommendationResponse:
        history = self.users.get(user_id)
        if history is None or (not history.purchased and not history.viewed):
            return self.recommend_trending(
                limit=limit,
                context="user",
                target_id=user_id,
                fallback_used=True,
                fallback_reason="cold_start_user",
            )

        purchased_set = set(history.purchased)
        viewed_set = set(history.viewed)

        preferred_categories: Counter[str] = Counter()
        preferred_tags: Counter[str] = Counter()
        co_boost: Counter[str] = Counter()

        for pid in history.purchased:
            prod = self._by_id.get(pid)
            if not prod:
                continue
            preferred_categories[prod.category] += 2
            preferred_tags.update(prod.tags)
            co_boost.update(self._co_purchase.get(pid, Counter()))

        for pid in history.viewed:
            prod = self._by_id.get(pid)
            if not prod:
                continue
            preferred_categories[prod.category] += 1
            preferred_tags.update(prod.tags)

        max_co = max(co_boost.values(), default=0)
        max_tag = max(preferred_tags.values(), default=0)
        candidates: list[RecommendationItem] = []

        for product in self.catalog:
            if product.product_id in purchased_set:
                continue
            co_score = (co_boost.get(product.product_id, 0) / max_co) if max_co > 0 else 0.0
            cat_score = 0.25 if preferred_categories.get(product.category, 0) > 0 else 0.0
            tag_hits = sum(preferred_tags.get(t, 0) for t in product.tags)
            tag_score = (
                min(0.4, (tag_hits / max(1, max_tag * len(product.tags))) * 0.6)
                if max_tag > 0
                else 0.0
            )
            view_bonus = 0.2 if product.product_id in viewed_set else 0.0
            score = min(1.0, 0.45 * co_score + cat_score + tag_score + view_bonus)

            if score <= 0:
                continue

            if co_boost.get(product.product_id, 0) > 0:
                reason = "Matches items frequently bought with your past orders"
            elif product.product_id in viewed_set:
                reason = "Recently viewed and aligned with your interests"
            else:
                reason = f"Matches your interest in {product.category}"

            candidates.append(
                self._to_item(product, score, "history_affinity", reason)
            )

        candidates.sort(key=lambda i: (i.score, i.product_id), reverse=True)
        selected = candidates[:limit]

        if not selected:
            return self.recommend_trending(
                limit=limit,
                exclude_ids=purchased_set,
                context="user",
                target_id=user_id,
                fallback_used=True,
                fallback_reason="insufficient_history_matches",
            )

        return RecommendationResponse(
            context="user",
            target_id=user_id,
            fallback_used=False,
            items=selected,
            total=len(selected),
        )


_default_engine = RecommendationEngine()


def get_recommendation_engine() -> RecommendationEngine:
    return _default_engine
