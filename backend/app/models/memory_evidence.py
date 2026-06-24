from sqlalchemy import ForeignKey, Text, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.common import TimestampMixin, UUIDMixin


class MemoryEvidence(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "memory_evidence"

    memory_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("atomic_memories.id", ondelete="cascade"), nullable=False, index=True)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    source_turn_id: Mapped[object | None] = mapped_column(UUID(as_uuid=True), ForeignKey("chat_turns.id", ondelete="set null"), nullable=True)
    source_selection_id: Mapped[object | None] = mapped_column(UUID(as_uuid=True), ForeignKey("manual_selections.id", ondelete="set null"), nullable=True)
    evidence_excerpt: Mapped[str | None] = mapped_column(Text, nullable=True)

    memory = relationship("AtomicMemory", back_populates="evidence")

