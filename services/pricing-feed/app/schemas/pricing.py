from decimal import Decimal
from pydantic import BaseModel, Field


class PriceQuoteRequest(BaseModel):
    """Placeholder schema for future pricing calculation requests."""

    sku: str = Field(..., min_length=1, max_length=128)
    base_price: Decimal = Field(..., ge=0)
    currency: str = Field(default="USD", min_length=3, max_length=3)


class CommissionEstimateRequest(BaseModel):
    """Placeholder schema for future commission calculation requests."""

    vendor_id: str = Field(..., min_length=1, max_length=128)
    category: str = Field(..., min_length=1, max_length=64)
    gross_amount: Decimal = Field(..., ge=0)
