from decimal import Decimal

from pydantic import BaseModel, Field

from app.engines import round_money, round_rate

DEFAULT_CATEGORY_RATES: dict[str, Decimal] = {
    "electronics": Decimal("0.0850"),
    "home": Decimal("0.1000"),
    "apparel": Decimal("0.1200"),
    "office": Decimal("0.0900"),
}
DEFAULT_BASE_RATE = Decimal("0.1000")
DEFAULT_PLATFORM_FEE_PER_LINE = Decimal("0.30")
MIN_EFFECTIVE_RATE = Decimal("0.0400")


class CommissionLineInput(BaseModel):
    sku: str = Field(..., min_length=1)
    category: str = Field(..., min_length=1)
    gross_amount: Decimal = Field(..., ge=0)


class CommissionCalculationRequest(BaseModel):
    seller_id: str = Field(..., min_length=1)
    seller_monthly_gmv: Decimal = Field(default=Decimal("0.00"), ge=0)
    platform_fee_per_line: Decimal = Field(
        default=DEFAULT_PLATFORM_FEE_PER_LINE, ge=0
    )
    lines: list[CommissionLineInput] = Field(..., min_length=1)


class CommissionLineBreakdown(BaseModel):
    sku: str
    category: str
    gross_amount: Decimal
    base_rate: Decimal
    tier_discount: Decimal
    effective_rate: Decimal
    commission_amount: Decimal
    platform_fee: Decimal
    total_fees: Decimal
    net_seller_payout: Decimal


class CommissionCalculationResult(BaseModel):
    seller_id: str
    tier_name: str
    gross_total: Decimal
    commission_total: Decimal
    platform_fee_total: Decimal
    total_fees: Decimal
    net_seller_payout: Decimal
    lines: list[CommissionLineBreakdown]


def resolve_volume_tier(monthly_gmv: Decimal) -> tuple[str, Decimal]:
    """Return (tier_name, rate_discount) based on seller trailing monthly GMV."""
    if monthly_gmv >= Decimal("50000.00"):
        return ("enterprise", Decimal("0.0200"))
    if monthly_gmv >= Decimal("10000.00"):
        return ("growth", Decimal("0.0100"))
    return ("standard", Decimal("0.0000"))


def calculate_commissions(
    request: CommissionCalculationRequest,
) -> CommissionCalculationResult:
    """Calculate category + volume-tiered commissions and net seller payout."""
    tier_name, tier_discount = resolve_volume_tier(request.seller_monthly_gmv)
    breakdowns: list[CommissionLineBreakdown] = []

    gross_total = Decimal("0.00")
    commission_total = Decimal("0.00")
    platform_fee_total = Decimal("0.00")
    net_total = Decimal("0.00")

    for line in request.lines:
        cat = line.category.strip().lower()
        base_rate = DEFAULT_CATEGORY_RATES.get(cat, DEFAULT_BASE_RATE)
        effective_rate = round_rate(max(MIN_EFFECTIVE_RATE, base_rate - tier_discount))
        gross = round_money(line.gross_amount)
        commission = round_money(gross * effective_rate)
        platform_fee = round_money(request.platform_fee_per_line) if gross > 0 else Decimal("0.00")
        total_fees = round_money(min(gross, commission + platform_fee))
        net_payout = round_money(max(Decimal("0.00"), gross - total_fees))

        gross_total = round_money(gross_total + gross)
        commission_total = round_money(commission_total + commission)
        platform_fee_total = round_money(platform_fee_total + platform_fee)
        net_total = round_money(net_total + net_payout)

        breakdowns.append(
            CommissionLineBreakdown(
                sku=line.sku.strip().upper(),
                category=cat,
                gross_amount=gross,
                base_rate=base_rate,
                tier_discount=tier_discount,
                effective_rate=effective_rate,
                commission_amount=commission,
                platform_fee=platform_fee,
                total_fees=total_fees,
                net_seller_payout=net_payout,
            )
        )

    return CommissionCalculationResult(
        seller_id=request.seller_id,
        tier_name=tier_name,
        gross_total=gross_total,
        commission_total=commission_total,
        platform_fee_total=platform_fee_total,
        total_fees=round_money(commission_total + platform_fee_total),
        net_seller_payout=net_total,
        lines=breakdowns,
    )
