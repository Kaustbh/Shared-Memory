import uuid

from sqlalchemy import String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.common import TimestampMixin, UUIDMixin


class User(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "users"

    auth_provider: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    auth_provider_user_id: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True, unique=True)
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    plan: Mapped[str] = mapped_column(String(32), nullable=False, default="free")

    sessions = relationship("UserSession", back_populates="user", cascade="all, delete-orphan")
    threads = relationship("MemoryThread", back_populates="user", cascade="all, delete-orphan")
    manual_selections = relationship("ManualSelection", back_populates="user", cascade="all, delete-orphan")
    atomic_memories = relationship("AtomicMemory", back_populates="user", cascade="all, delete-orphan")
    audit_logs = relationship("AuditLog", back_populates="user", cascade="all, delete-orphan")

