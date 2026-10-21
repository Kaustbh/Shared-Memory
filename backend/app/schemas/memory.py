from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.common import Timestamped


class ThreadSummaryRead(Timestamped):
    id: UUID
    thread_id: UUID
    summary_text: str
    version: int


class MemoryRead(Timestamped):
    id: UUID
    thread_id: UUID
    user_id: UUID
    title: str
    canonical_text: str
    structured_payload_json: dict | None
    normalized_text: str
    status: str
    first_seen_at: datetime
    last_updated_at: datetime
    current_version: int


class ThreadContextRead(BaseModel):
    summary: ThreadSummaryRead | None
    memories: list[MemoryRead]
    total_count: int
    next_cursor: str | None


class MemoryPageRead(BaseModel):
    items: list[MemoryRead]
    next_cursor: str | None


class ManualMemoryCreate(BaseModel):
    title: str = Field(min_length=1, max_length=50)
    content: str = Field(min_length=1, max_length=5000)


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
