from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.common import Timestamped


class ThreadSummaryRead(Timestamped):
    id: UUID
    thread_id: UUID
    summary_text: str
    version: int
    based_on_turn_cursor: str | None


class MemoryRead(Timestamped):
    id: UUID
    thread_id: UUID
    user_id: UUID
    memory_type: str
    subtype: str | None
    title: str
    canonical_text: str
    embedding_text: str
    structured_payload_json: dict | None
    normalized_text: str
    confidence: float
    source_type: str
    status: str
    importance_score: float
    first_seen_at: datetime
    last_updated_at: datetime
    current_version: int


class MemorySearchRequest(BaseModel):
    query: str = Field(min_length=1)
    thread_id: UUID | None = None
    memory_type: str | None = None
    limit: int = Field(default=10, ge=1, le=50)


class MemorySearchResult(BaseModel):
    memory: MemoryRead
    score: float


class MemorySearchResponse(BaseModel):
    items: list[MemorySearchResult]
