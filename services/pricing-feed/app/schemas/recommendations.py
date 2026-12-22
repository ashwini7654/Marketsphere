from pydantic import BaseModel, Field


class RecommendationQuery(BaseModel):
    """Placeholder schema for future recommendations and AI retrieval queries."""

    query: str = Field(..., min_length=1, max_length=512)
    limit: int = Field(default=10, ge=1, le=50)
