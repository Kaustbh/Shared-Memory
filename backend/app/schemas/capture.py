from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.common import Timestamped


class ChatTurnIngest(BaseModel):
    thread_id: UUID
    source_site: str = Field(min_length=1, max_length=64)
    source_url: str | None = None
    prompt_text: str = Field(min_length=1)
    reply_text: str = Field(min_length=1)
    prompt_hash: str
    reply_hash: str
    capture_method: str = Field(default="dom_observer", max_length=64)
    is_partial: bool = False
    captured_at: datetime
    response_completed_at: datetime | None = None


class ManualSelectionIngest(BaseModel):
    thread_id: UUID
    source_site: str | None = None
    source_url: str | None = None
    selected_text: str = Field(min_length=1)
    selection_hash: str = Field(min_length=1)


class ProcessingAck(BaseModel):
    id: UUID
    status: str
    correlation_id: UUID
