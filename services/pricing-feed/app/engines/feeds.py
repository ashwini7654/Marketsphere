import csv
import io
import json
import re
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field

from app.engines import parse_decimal, round_money

ALLOWED_CURRENCIES = {"USD", "EUR", "GBP", "CAD", "INR"}

CATEGORY_ALIASES: dict[str, str] = {
    "electronics": "electronics",
    "elec": "electronics",
    "audio": "electronics",
    "tech": "electronics",
    "home": "home",
    "kitchen": "home",
    "lighting": "home",
    "apparel": "apparel",
    "clothing": "apparel",
    "bags": "apparel",
    "office": "office",
    "desk": "office",
    "workspace": "office",
}

SKU_CLEAN_RE = re.compile(r"[^A-Z0-9-]+")
WS_RE = re.compile(r"\s+")


class NormalizedFeedItem(BaseModel):
    row_number: int
    sku: str
    title: str
    seller_id: str
    category: str
    price: Decimal
    currency: str
    stock: int


class FeedRowError(BaseModel):
    row_number: int
    raw_sku: str | None = None
    errors: list[str]


class FeedImportResult(BaseModel):
    format: str
    total_rows: int
    valid_count: int
    error_count: int
    duplicate_count: int
    items: list[NormalizedFeedItem]
    errors: list[FeedRowError]
    fatal_error: str | None = None


def _clean_text(value: Any) -> str:
    if value is None:
        return ""
    return WS_RE.sub(" ", str(value)).strip()


def _normalize_sku(raw: str) -> str:
    cleaned = _clean_text(raw).upper().replace("_", "-").replace(" ", "-")
    return SKU_CLEAN_RE.sub("", cleaned)


def _normalize_row(
    row: dict[str, Any],
    row_number: int,
    seen_skus: set[str],
) -> tuple[NormalizedFeedItem | None, FeedRowError | None, bool]:
    errors: list[str] = []

    raw_sku = _clean_text(row.get("sku"))
    sku = _normalize_sku(raw_sku)
    if len(sku) < 3 or len(sku) > 40:
        errors.append("sku must normalize to 3-40 alphanumeric/hyphen characters")

    is_duplicate = False
    if sku and sku in seen_skus:
        is_duplicate = True
        errors.append(f"duplicate sku '{sku}' in feed batch")

    title = _clean_text(row.get("title") or row.get("name"))
    if len(title) < 2:
        errors.append("title must be at least 2 characters")

    seller_id = _clean_text(row.get("seller_id") or row.get("vendor_id")).lower()
    if not seller_id:
        errors.append("seller_id is required")

    raw_cat = _clean_text(row.get("category")).lower()
    category = CATEGORY_ALIASES.get(raw_cat, "")
    if not category:
        errors.append(f"unsupported category '{raw_cat or ''}'")

    currency = _clean_text(row.get("currency") or "USD").upper()
    if currency not in ALLOWED_CURRENCIES:
        errors.append(f"unsupported currency '{currency}'")

    price = Decimal("0.00")
    try:
        parsed_price = parse_decimal(row.get("price"), "price")
        if parsed_price <= 0:
            errors.append("price must be greater than zero")
        else:
            price = round_money(parsed_price)
    except ValueError as exc:
        errors.append(str(exc))

    stock = 0
    raw_stock = row.get("stock")
    if raw_stock is None or str(raw_stock).strip() == "":
        errors.append("stock is required")
    else:
        try:
            stock_dec = parse_decimal(raw_stock, "stock")
            if stock_dec != int(stock_dec) or stock_dec < 0:
                errors.append("stock must be a non-negative integer")
            else:
                stock = int(stock_dec)
        except ValueError:
            errors.append("stock must be a non-negative integer")

    if errors:
        return (
            None,
            FeedRowError(row_number=row_number, raw_sku=raw_sku or None, errors=errors),
            is_duplicate,
        )

    seen_skus.add(sku)
    return (
        NormalizedFeedItem(
            row_number=row_number,
            sku=sku,
            title=title,
            seller_id=seller_id,
            category=category,
            price=price,
            currency=currency,
            stock=stock,
        ),
        None,
        False,
    )


def process_feed_rows(
    rows: list[dict[str, Any]],
    feed_format: str = "json",
) -> FeedImportResult:
    """Validate, normalize, and deduplicate parsed feed rows with per-row error reporting."""
    seen_skus: set[str] = set()
    items: list[NormalizedFeedItem] = []
    errors: list[FeedRowError] = []
    duplicate_count = 0

    for idx, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            errors.append(
                FeedRowError(
                    row_number=idx,
                    errors=["row must be a key-value object"],
                )
            )
            continue
        item, err, is_dup = _normalize_row(row, idx, seen_skus)
        if is_dup:
            duplicate_count += 1
        if item is not None:
            items.append(item)
        if err is not None:
            errors.append(err)

    return FeedImportResult(
        format=feed_format,
        total_rows=len(rows),
        valid_count=len(items),
        error_count=len(errors),
        duplicate_count=duplicate_count,
        items=items,
        errors=errors,
    )


def process_feed_csv(csv_text: str) -> FeedImportResult:
    """Parse and normalize a bulk CSV feed without aborting on bad rows."""
    if not csv_text or not csv_text.strip():
        return FeedImportResult(
            format="csv",
            total_rows=0,
            valid_count=0,
            error_count=0,
            duplicate_count=0,
            items=[],
            errors=[],
            fatal_error="CSV feed content is empty",
        )

    try:
        reader = csv.DictReader(io.StringIO(csv_text.strip()))
        if not reader.fieldnames:
            return FeedImportResult(
                format="csv",
                total_rows=0,
                valid_count=0,
                error_count=0,
                duplicate_count=0,
                items=[],
                errors=[],
                fatal_error="CSV header row is missing",
            )
        rows = [
            {str(k).strip().lower(): v for k, v in row.items() if k is not None}
            for row in reader
        ]
    except csv.Error as exc:
        return FeedImportResult(
            format="csv",
            total_rows=0,
            valid_count=0,
            error_count=0,
            duplicate_count=0,
            items=[],
            errors=[],
            fatal_error=f"Malformed CSV input: {exc}",
        )

    return process_feed_rows(rows, feed_format="csv")


def process_feed_json(json_text: str) -> FeedImportResult:
    """Parse and normalize a bulk JSON array feed gracefully."""
    if not json_text or not json_text.strip():
        return FeedImportResult(
            format="json",
            total_rows=0,
            valid_count=0,
            error_count=0,
            duplicate_count=0,
            items=[],
            errors=[],
            fatal_error="JSON feed content is empty",
        )

    try:
        parsed = json.loads(json_text)
    except json.JSONDecodeError as exc:
        return FeedImportResult(
            format="json",
            total_rows=0,
            valid_count=0,
            error_count=0,
            duplicate_count=0,
            items=[],
            errors=[],
            fatal_error=f"Malformed JSON input: {exc.msg}",
        )

    if not isinstance(parsed, list):
        return FeedImportResult(
            format="json",
            total_rows=0,
            valid_count=0,
            error_count=0,
            duplicate_count=0,
            items=[],
            errors=[],
            fatal_error="JSON feed must be an array of row objects",
        )

    return process_feed_rows(parsed, feed_format="json")
