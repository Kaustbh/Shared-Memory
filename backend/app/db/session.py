from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.exc import DBAPIError
from app.core.config import get_settings

import logging
logger = logging.getLogger(__name__)

settings = get_settings()

engine = create_engine(
    settings.sqlalchemy_database_url,
    pool_pre_ping=True,
    pool_size=settings.database_pool_size,
    max_overflow=settings.database_max_overflow,
    pool_timeout=settings.database_pool_timeout_seconds,
    pool_recycle=settings.database_pool_recycle_seconds,
    pool_use_lifo=True,
    connect_args={
        "connect_timeout": settings.database_connect_timeout_seconds,
        "prepare_threshold": None  # Crucial for PgBouncer / Supabase connection proxies
    },
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    except Exception as exc:
        # 🚨 CRITICAL PRODUCTION FIX: 
        # If any query fails, forcefully roll back the transaction immediately 
        # to unlock database rows and free the connection back to the pool cleanly.
        try:
            db.rollback()
        except DBAPIError as rollback_err:
            logger.error(f"Database rollback sequence failed under error block: {str(rollback_err)}")
        raise exc
    finally:
        db.close()
