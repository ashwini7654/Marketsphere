from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

TWO_PLACES = Decimal("0.01")
FOUR_PLACES = Decimal("0.0001")


def round_money(value: Decimal) -> Decimal:
    """Round a Decimal monetary value deterministically using ROUND_HALF_UP."""
    return value.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def round_rate(value: Decimal) -> Decimal:
    """Round a rate (e.g., 0.0850) deterministically using ROUND_HALF_UP."""
    return value.quantize(FOUR_PLACES, rounding=ROUND_HALF_UP)


def parse_decimal(raw: object, field_name: str = "value") -> Decimal:
    """Parse untrusted numeric/string input strictly into a finite Decimal."""
    if raw is None or isinstance(raw, bool):
        raise ValueError(f"{field_name} must be a valid decimal number.")
    text = str(raw).strip().replace(",", "")
    if not text:
        raise ValueError(f"{field_name} cannot be empty.")
    try:
        dec = Decimal(text)
    except InvalidOperation as exc:
        raise ValueError(f"{field_name} is not a valid decimal number.") from exc
    if not dec.is_finite():
        raise ValueError(f"{field_name} must be finite.")
    return dec
