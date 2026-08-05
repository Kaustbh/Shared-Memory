from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.common import TimestampMixin, UUIDMixin


class MemoryThread(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "memory_threads"

    user_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="cascade"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    color: Mapped[str] = mapped_column(String(32), nullable=False, default="#ff2d78")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active")

    user = relationship("User", back_populates="threads")
    source_links = relationship("ThreadSourceLink", back_populates="thread", cascade="all, delete-orphan")
    turns = relationship("ChatTurn", back_populates="thread", cascade="all, delete-orphan")
    summary = relationship("ThreadSummary", back_populates="thread", uselist=False, cascade="all, delete-orphan")
    selections = relationship("ManualSelection", back_populates="thread", cascade="all, delete-orphan")
    memories = relationship("AtomicMemory", back_populates="thread", cascade="all, delete-orphan")


class ThreadSourceLink(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "thread_source_links"

    thread_id: Mapped[object] = mapped_column(UUID(as_uuid=True), ForeignKey("memory_threads.id", ondelete="cascade"), nullable=False, index=True)
    site_name: Mapped[str] = mapped_column(String(64), nullable=False)
    site_conversation_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    tab_session_fingerprint: Mapped[str | None] = mapped_column(String(255), nullable=True)

    thread = relationship("MemoryThread", back_populates="source_links")

