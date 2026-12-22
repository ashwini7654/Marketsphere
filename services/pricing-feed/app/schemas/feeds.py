from typing import Literal
from pydantic import BaseModel, Field


class FeedImportRequest(BaseModel):
    """Placeholder schema for future bulk feed ingestion jobs."""

    vendor_id: str = Field(..., min_length=1, max_length=128)
    format: Literal["csv", "json"] = "csv"
    source_uri: str = Field(..., min_length=1)
