from sqlalchemy import DateTime, ForeignKey, Index, Numeric, String, text, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.common import TimestampMixin, UUIDMixin


class AtomicMemory(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "atomic_memories"
    __table_args__ = (
        Index(
            "ix_atomic_memories_thread_first_seen_id", 
            "thread_id", 
            text("first_seen_at DESC"), 
            text("id DESC")
        ),
    )

    thread_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("memory_threads.id", ondelete="cascade"), nullable=False, index=True)
    user_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="cascade"), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    canonical_text: Mapped[str] = mapped_column(Text, nullable=False)
    structured_payload_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    normalized_text: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active", index=True)
    first_seen_at: Mapped[object] = mapped_column(DateTime(timezone=True), nullable=False)
    last_updated_at: Mapped[object] = mapped_column(DateTime(timezone=True), nullable=False)
    current_version: Mapped[int] = mapped_column(nullable=False, default=1)

    thread = relationship("MemoryThread", back_populates="memories")
    user = relationship("User", back_populates="atomic_memories")
    evidence = relationship("MemoryEvidence", back_populates="memory", cascade="all, delete-orphan")
    embedding = relationship("MemoryEmbedding", back_populates="memory", cascade="all, delete-orphan", uselist=False)

