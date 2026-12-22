from decimal import Decimal

from fastapi.testclient import TestClient

from app.engines.commissions import (
    CommissionCalculationRequest,
    CommissionLineInput,
    calculate_commissions,
)
from app.engines.promotions import CartLine, PromotionRule, evaluate_promotions
from app.main import app

client = TestClient(app)


def test_percentage_and_round_half_up() -> None:
    lines = [
        CartLine(
            sku="NS-1",
            category="electronics",
            seller_id="vnd-a",
            unit_price=Decimal("10.05"),
            quantity=1,
        )
    ]
    # 10% of 10.05 = 1.005 -> ROUND_HALF_UP => 1.01
    rules = [
        PromotionRule(
            code="TENOFF",
            promo_type="percentage",
            value=Decimal("10"),
        )
    ]
    result = evaluate_promotions(lines, rules)
    assert result.subtotal == Decimal("10.05")
    assert result.total_discount == Decimal("1.01")
    assert result.final_total == Decimal("9.04")


def test_buy_x_get_y_discounts_cheapest_eligible_unit() -> None:
    lines = [
        CartLine(
            sku="A",
            category="apparel",
            seller_id="vnd-a",
            unit_price=Decimal("50.00"),
            quantity=2,
        ),
        CartLine(
            sku="B",
            category="apparel",
            seller_id="vnd-a",
            unit_price=Decimal("20.00"),
            quantity=1,
        ),
    ]
    rules = [
        PromotionRule(
            code="B2G1",
            promo_type="buy_x_get_y",
            value=Decimal("0"),
            buy_quantity=2,
            get_quantity=1,
            categories=["apparel"],
        )
    ]
    result = evaluate_promotions(lines, rules)
    assert result.total_discount == Decimal("20.00")
    assert result.final_total == Decimal("100.00")


def test_stackability_scoping_and_min_subtotal() -> None:
    lines = [
        CartLine(
            sku="E-1",
            category="electronics",
            seller_id="vnd-a",
            unit_price=Decimal("100.00"),
            quantity=1,
        ),
        CartLine(
            sku="H-1",
            category="home",
            seller_id="vnd-b",
            unit_price=Decimal("50.00"),
            quantity=1,
        ),
    ]
    rules = [
        PromotionRule(
            code="TOO_HIGH",
            promo_type="fixed_amount",
            value=Decimal("10.00"),
            min_cart_subtotal=Decimal("500.00"),
            priority=1,
        ),
        PromotionRule(
            code="WRONG_SELLER",
            promo_type="percentage",
            value=Decimal("20"),
            seller_ids=["vnd-z"],
            priority=2,
        ),
        PromotionRule(
            code="STACK1",
            promo_type="fixed_amount",
            value=Decimal("10.00"),
            stackable=True,
            priority=5,
        ),
        PromotionRule(
            code="STACK2",
            promo_type="percentage",
            value=Decimal("10"),
            categories=["electronics"],
            stackable=True,
            priority=6,
        ),
        PromotionRule(
            code="EXCLUSIVE",
            promo_type="fixed_amount",
            value=Decimal("30.00"),
            stackable=False,
            priority=10,
        ),
    ]

    result = evaluate_promotions(lines, rules)
    assert [p.code for p in result.applied_promotions] == ["STACK1", "STACK2"]
    assert result.total_discount == Decimal("20.00")
    rejected_map = {r.code: r.reason for r in result.rejected_promotions}
    assert rejected_map["TOO_HIGH"] == "min_subtotal_not_met"
    assert rejected_map["WRONG_SELLER"] == "no_eligible_items"
    assert rejected_map["EXCLUSIVE"] == "not_stackable"


def test_tiered_category_commission_calculation() -> None:
    req = CommissionCalculationRequest(
        seller_id="vnd-northstar",
        seller_monthly_gmv=Decimal("15000.00"),  # growth tier (-1.00%)
        lines=[
            CommissionLineInput(
                sku="ns-1", category="electronics", gross_amount=Decimal("200.00")
            ),
            CommissionLineInput(
                sku="ns-2", category="apparel", gross_amount=Decimal("100.05")
            ),
        ],
    )
    res = calculate_commissions(req)
    assert res.tier_name == "growth"
    # electronics: 8.5% - 1% = 7.5% * 200.00 = 15.00
    assert res.lines[0].effective_rate == Decimal("0.0750")
    assert res.lines[0].commission_amount == Decimal("15.00")
    # apparel: 12% - 1% = 11% * 100.05 = 11.0055 -> ROUND_HALF_UP => 11.01
    assert res.lines[1].effective_rate == Decimal("0.1100")
    assert res.lines[1].commission_amount == Decimal("11.01")
    assert res.platform_fee_total == Decimal("0.60")
    assert res.net_seller_payout == Decimal("273.44")

    # Verify HTTP endpoint matches library output
    http_res = client.post(
        "/v1/commissions/calculate",
        json={
            "seller_id": "vnd-northstar",
            "seller_monthly_gmv": "15000.00",
            "lines": [
                {"sku": "ns-1", "category": "electronics", "gross_amount": "200.00"},
                {"sku": "ns-2", "category": "apparel", "gross_amount": "100.05"},
            ],
        },
    )
    assert http_res.status_code == 200
    assert http_res.json()["net_seller_payout"] == "273.44"
