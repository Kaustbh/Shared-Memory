from __future__ import annotations

import logging
from uuid import UUID

from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import utcnow
from app.db.session import SessionLocal
from app.models.chat_turn import ChatTurn
from app.models.manual_selection import ManualSelection
from app.models.processing_job import ProcessingJob
from app.services.memory_service import MemoryService
from app.workers.celery_app import celery_app

settings = get_settings()
logger = logging.getLogger(__name__)

# Define explicit operational exceptions that are allowed to trigger an automated retry
RETRYABLE_EXCEPTIONS = (TimeoutError, ConnectionError, RuntimeError)

def _mark_job_started(db, correlation_id: UUID) -> ProcessingJob | None:
    job = db.scalar(select(ProcessingJob).where(ProcessingJob.correlation_id == correlation_id))
    if job is not None:
        job.status = "running"
        job.updated_at = utcnow()
        db.commit()
        logger.info("job_started", extra={"correlation_id": str(correlation_id), "job_type": job.job_type})
    return job


def _mark_job_done(db, correlation_id: UUID) -> None:
    job = db.scalar(select(ProcessingJob).where(ProcessingJob.correlation_id == correlation_id))
    if job is not None:
        job.status = "completed"
        job.updated_at = utcnow()
        db.commit()
        logger.info("job_completed", extra={"correlation_id": str(correlation_id), "job_type": job.job_type})


def _mark_job_failed(db, correlation_id: UUID, error_message: str) -> None:
    job = db.scalar(select(ProcessingJob).where(ProcessingJob.correlation_id == correlation_id))
    if job is not None:
        job.status = "failed"
        job.retry_count += 1
        job.error_message = error_message[:1000]
        job.updated_at = utcnow()
        db.commit()
        logger.error(
            "job_failed",
            extra={"correlation_id": str(correlation_id), "job_type": job.job_type, "error_message": error_message},
        )


@celery_app.task(
    name="process_chat_turn_task",
    bind=True,
    max_retries=3,                   # Increased to 5 for smoother exponential curves
    autoretry_for=RETRYABLE_EXCEPTIONS, # 🛡️ Fail-fast protection: ONLY retry on network/timeout bugs
    default_retry_delay=15,           # Base starting backoff delay (seconds)
    retry_backoff=True,              # 📈 Enable Exponential Backoff (5s, 10s, 20s, 40s...)
    retry_backoff_max=300,           # 🛑 Maximum backoff ceiling capped at 5 minutes
    retry_jitter=True,               # 🎲 Inject random Jitter timing to spread out traffic spikes
)
def process_chat_turn_task(self, turn_id: str, correlation_id: str) -> dict[str, str]:
    db = SessionLocal()
    try:
        _mark_job_started(db, UUID(correlation_id))
        turn = db.get(ChatTurn, UUID(turn_id))
        if turn is None:
            raise RuntimeError("Chat turn not found")
        service = MemoryService(db, settings)
        service.ingest_chat_turn(turn)
        turn.processing_status = "processed"
        db.commit()
        _mark_job_done(db, UUID(correlation_id))
        return {"status": "ok"}

    except RETRYABLE_EXCEPTIONS as exc:
        db.rollback()
        
        # Use your exact existing function to log the error and increment the retry_count
        _mark_job_failed(
            db, 
            UUID(correlation_id), 
            f"[Attempt {self.request.retries + 1}/{self.max_retries + 1}] {str(exc)}"
        )
        
        raise 
    except Exception as fatal_error:
        # 🚨 CRITICAL ISOLATION: Uncaught system bugs (Code errors, syntax errors) fail fast
        db.rollback()
        _mark_job_failed(db, UUID(correlation_id), f"Fatal Non-Retryable Exception: {str(fatal_error)}")
        return {"status": "fatal_error", "reason": str(fatal_error)}
    
    finally:
        db.close()


@celery_app.task(
    name="process_chat_turn_task",
    bind=True,
    max_retries=3,                   # Increased to 5 for smoother exponential curves
    autoretry_for=RETRYABLE_EXCEPTIONS, # 🛡️ Fail-fast protection: ONLY retry on network/timeout bugs
    default_retry_delay=15,           # Base starting backoff delay (seconds)
    retry_backoff=True,              # 📈 Enable Exponential Backoff (5s, 10s, 20s, 40s...)
    retry_backoff_max=300,           # 🛑 Maximum backoff ceiling capped at 5 minutes
    retry_jitter=True,               # 🎲 Inject random Jitter timing to spread out traffic spikes
)
def process_manual_selection_task(self, selection_id: str, correlation_id: str) -> dict[str, str]:
    db = SessionLocal()
    try:
        _mark_job_started(db, UUID(correlation_id))
        selection = db.get(ManualSelection, UUID(selection_id))
        if selection is None:
            raise RuntimeError("Manual selection not found")
        service = MemoryService(db, settings)
        service.ingest_manual_selection(selection)
        selection.processing_status = "processed"
        db.commit()
        _mark_job_done(db, UUID(correlation_id))
        return {"status": "ok"}
    
    except RETRYABLE_EXCEPTIONS as exc:
        db.rollback()
        
        # Use your exact existing function to log the error and increment the retry_count
        _mark_job_failed(
            db, 
            UUID(correlation_id), 
            f"[Attempt {self.request.retries + 1}/{self.max_retries + 1}] {str(exc)}"
        )
        
        raise 
    except Exception as fatal_error:
        # 🚨 CRITICAL ISOLATION: Uncaught system bugs (Code errors, syntax errors) fail fast
        db.rollback()
        _mark_job_failed(db, UUID(correlation_id), f"Fatal Non-Retryable Exception: {str(fatal_error)}")
        return {"status": "fatal_error", "reason": str(fatal_error)}
    finally:
        db.close()
