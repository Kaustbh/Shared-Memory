from sqlalchemy import ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from pgvector.sqlalchemy import Vector

from app.db.base import Base
from app.models.common import TimestampMixin, UUIDMixin


class MemoryEmbedding(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "memory_embeddings"

    memory_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("atomic_memories.id", ondelete="cascade"), nullable=False, unique=True, index=True)
    embedding_model: Mapped[str] = mapped_column(String(128), nullable=False)
    vector: Mapped[list[float] | None] = mapped_column(Vector(384), nullable=True)

    memory = relationship("AtomicMemory", back_populates="embedding")

