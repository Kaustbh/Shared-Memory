from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.common import TimestampMixin, UUIDMixin


class ThreadSummary(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "thread_summaries"

    thread_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("memory_threads.id", ondelete="cascade"), nullable=False, index=True)
    summary_text: Mapped[str] = mapped_column(Text, nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    based_on_turn_cursor: Mapped[str | None] = mapped_column(String(255), nullable=True)

    thread = relationship("MemoryThread", back_populates="summaries")

