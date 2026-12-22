from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from pydantic import BaseModel, Field

from app.engines import round_money


class CartLine(BaseModel):
    sku: str = Field(..., min_length=1)
    category: str = Field(..., min_length=1)
    seller_id: str = Field(..., min_length=1)
    unit_price: Decimal = Field(..., gt=0)
    quantity: int = Field(..., ge=1, le=1000)


class PromotionRule(BaseModel):
    code: str = Field(..., min_length=1, max_length=64)
    promo_type: Literal["percentage", "fixed_amount", "buy_x_get_y"]
    value: Decimal = Field(..., ge=0)
    # buy_x_get_y configuration (e.g., buy 2 get 1 free)
    buy_quantity: int = Field(default=2, ge=1)
    get_quantity: int = Field(default=1, ge=1)
    min_cart_subtotal: Decimal = Field(default=Decimal("0.00"), ge=0)
    categories: list[str] = Field(default_factory=list)
    seller_ids: list[str] = Field(default_factory=list)
    max_discount: Decimal | None = Field(default=None, gt=0)
    stackable: bool = False
    priority: int = Field(default=100, ge=0)


class AppliedPromotion(BaseModel):
    code: str
    promo_type: str
    discount_amount: Decimal
    stackable: bool


class RejectedPromotion(BaseModel):
    code: str
    reason: str


class PromotionEvaluationResult(BaseModel):
    subtotal: Decimal
    total_discount: Decimal
    final_total: Decimal
    applied_promotions: list[AppliedPromotion]
    rejected_promotions: list[RejectedPromotion]


def _eligible_lines(lines: list[CartLine], rule: PromotionRule) -> list[CartLine]:
    cat_filter = {c.strip().lower() for c in rule.categories if c.strip()}
    seller_filter = {s.strip().lower() for s in rule.seller_ids if s.strip()}

    matched: list[CartLine] = []
    for line in lines:
        if cat_filter and line.category.strip().lower() not in cat_filter:
            continue
        if seller_filter and line.seller_id.strip().lower() not in seller_filter:
            continue
        matched.append(line)
    return matched


def _compute_rule_discount(
    rule: PromotionRule,
    eligible: list[CartLine],
    eligible_subtotal: Decimal,
) -> Decimal:
    if rule.promo_type == "percentage":
        pct = min(rule.value, Decimal("100"))
        raw = eligible_subtotal * (pct / Decimal("100"))
    elif rule.promo_type == "fixed_amount":
        raw = min(rule.value, eligible_subtotal)
    else:
        # buy_x_get_y: expand eligible unit prices, sort ascending, discount cheapest free units.
        unit_prices: list[Decimal] = []
        for line in eligible:
            unit_prices.extend([line.unit_price] * line.quantity)
        unit_prices.sort()
        group_size = rule.buy_quantity + rule.get_quantity
        free_units = (len(unit_prices) // group_size) * rule.get_quantity
        raw = sum(unit_prices[:free_units], Decimal("0.00"))

    if rule.max_discount is not None:
        raw = min(raw, rule.max_discount)

    return round_money(min(raw, eligible_subtotal))


def evaluate_promotions(
    lines: list[CartLine],
    rules: list[PromotionRule],
) -> PromotionEvaluationResult:
    """
    Evaluate marketplace promotion rules deterministically using Decimal ROUND_HALF_UP.

    Stackability policy:
    - Rules are sorted by ascending `priority`, then `code`.
    - Once a non-stackable promotion is applied, subsequent promotions are rejected
      with reason `not_stackable`.
    - If a stackable promotion has already been applied, a non-stackable promotion
      cannot be stacked on top and is rejected with `not_stackable`.
    - Total discount never exceeds the cart subtotal.
    """
    subtotal = round_money(
        sum((line.unit_price * line.quantity for line in lines), Decimal("0.00"))
    )
    if subtotal <= 0:
        return PromotionEvaluationResult(
            subtotal=Decimal("0.00"),
            total_discount=Decimal("0.00"),
            final_total=Decimal("0.00"),
            applied_promotions=[],
            rejected_promotions=[
                RejectedPromotion(code=r.code, reason="empty_cart") for r in rules
            ],
        )

    ordered_rules = sorted(rules, key=lambda r: (r.priority, r.code.upper()))
    applied: list[AppliedPromotion] = []
    rejected: list[RejectedPromotion] = []
    running_discount = Decimal("0.00")
    has_non_stackable = False

    for rule in ordered_rules:
        if subtotal < rule.min_cart_subtotal:
            rejected.append(
                RejectedPromotion(code=rule.code, reason="min_subtotal_not_met")
            )
            continue

        eligible = _eligible_lines(lines, rule)
        if not eligible:
            rejected.append(
                RejectedPromotion(code=rule.code, reason="no_eligible_items")
            )
            continue

        if has_non_stackable:
            rejected.append(RejectedPromotion(code=rule.code, reason="not_stackable"))
            continue

        if not rule.stackable and applied:
            rejected.append(RejectedPromotion(code=rule.code, reason="not_stackable"))
            continue

        eligible_subtotal = round_money(
            sum((line.unit_price * line.quantity for line in eligible), Decimal("0.00"))
        )
        discount = _compute_rule_discount(rule, eligible, eligible_subtotal)
        remaining_cap = round_money(max(Decimal("0.00"), subtotal - running_discount))
        discount = min(discount, remaining_cap)

        if discount <= 0:
            rejected.append(
                RejectedPromotion(code=rule.code, reason="zero_discount_computed")
            )
            continue

        running_discount = round_money(running_discount + discount)
        if not rule.stackable:
            has_non_stackable = True

        applied.append(
            AppliedPromotion(
                code=rule.code.upper(),
                promo_type=rule.promo_type,
                discount_amount=discount,
                stackable=rule.stackable,
            )
        )

    final_total = round_money(max(Decimal("0.00"), subtotal - running_discount))
    return PromotionEvaluationResult(
        subtotal=subtotal,
        total_discount=running_discount,
        final_total=final_total,
        applied_promotions=applied,
        rejected_promotions=rejected,
    )
