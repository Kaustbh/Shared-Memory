from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.common import TimestampMixin, UUIDMixin


class ChatTurn(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "chat_turns"

    thread_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("memory_threads.id", ondelete="cascade"), nullable=False, index=True)
    user_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="cascade"), nullable=False)
    source_site: Mapped[str] = mapped_column(String(64), nullable=False)
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    prompt_text: Mapped[str] = mapped_column(Text, nullable=False)
    reply_text: Mapped[str] = mapped_column(Text, nullable=False)
    prompt_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    reply_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    capture_method: Mapped[str] = mapped_column(String(64), nullable=False)
    is_partial: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    processing_status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending", index=True)
    captured_at: Mapped[object] = mapped_column(DateTime(timezone=True), nullable=False)
    response_completed_at: Mapped[object | None] = mapped_column(DateTime(timezone=True), nullable=True)

    thread = relationship("MemoryThread", back_populates="turns")
    user = relationship("User")

