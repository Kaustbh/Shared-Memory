from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.common import TimestampMixin, UUIDMixin


class AtomicMemoryVersion(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "atomic_memory_versions"

    memory_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("atomic_memories.id", ondelete="cascade"), nullable=False, index=True)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    canonical_text: Mapped[str] = mapped_column(Text, nullable=False)
    embedding_text: Mapped[str] = mapped_column(Text, nullable=False)
    structured_payload_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    change_type: Mapped[str] = mapped_column(String(32), nullable=False)

    memory = relationship("AtomicMemory", back_populates="versions")

