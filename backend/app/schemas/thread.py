from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.common import Timestamped


class ThreadCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str | None = None
    color: str = Field(min_length=4, max_length=32)


class ThreadUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    status: str | None = None
    color: str | None = None


class ThreadRead(Timestamped):
    id: UUID
    user_id: UUID
    title: str
    description: str | None
    status: str
    color: str


class ThreadSourceLinkCreate(BaseModel):
    site_name: str = Field(min_length=1, max_length=64)
    site_conversation_id: str | None = None
    source_url: str | None = None
    tab_session_fingerprint: str | None = None


class ThreadSourceLinkRead(Timestamped):
    id: UUID
    thread_id: UUID
    site_name: str
    site_conversation_id: str | None
    source_url: str | None
    tab_session_fingerprint: str | None

