from sqlalchemy import DateTime, ForeignKey, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.common import TimestampMixin, UUIDMixin


class AtomicMemory(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "atomic_memories"

    thread_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("memory_threads.id", ondelete="cascade"), nullable=False, index=True)
    user_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="cascade"), nullable=False)
    memory_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    subtype: Mapped[str | None] = mapped_column(String(64), nullable=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    canonical_text: Mapped[str] = mapped_column(Text, nullable=False)
    embedding_text: Mapped[str] = mapped_column(Text, nullable=False)
    structured_payload_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    normalized_text: Mapped[str] = mapped_column(Text, nullable=False)
    confidence: Mapped[float] = mapped_column(Numeric(5, 4), nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active", index=True)
    importance_score: Mapped[float] = mapped_column(Numeric(5, 4), nullable=False, default=0.5)
    first_seen_at: Mapped[object] = mapped_column(DateTime(timezone=True), nullable=False)
    last_updated_at: Mapped[object] = mapped_column(DateTime(timezone=True), nullable=False)
    current_version: Mapped[int] = mapped_column(nullable=False, default=1)

    thread = relationship("MemoryThread", back_populates="memories")
    user = relationship("User", back_populates="atomic_memories")
    versions = relationship("AtomicMemoryVersion", back_populates="memory", cascade="all, delete-orphan")
    evidence = relationship("MemoryEvidence", back_populates="memory", cascade="all, delete-orphan")
    embedding = relationship("MemoryEmbedding", back_populates="memory", cascade="all, delete-orphan", uselist=False)

