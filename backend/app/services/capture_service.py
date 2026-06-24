from __future__ import annotations

import logging
from datetime import timedelta
from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import utcnow
from app.models.chat_turn import ChatTurn
from app.models.manual_selection import ManualSelection
from app.models.processing_job import ProcessingJob
from app.models.thread import MemoryThread
from app.schemas.capture import ChatTurnIngest, ManualSelectionIngest
from app.workers.tasks import process_chat_turn_task, process_manual_selection_task

logger = logging.getLogger(__name__)


class CaptureService:
    def __init__(self, db: Session):
        self.db = db

    def ingest_chat_turn(self, user_id: UUID, payload: ChatTurnIngest, correlation_id: UUID | None = None) -> tuple[ChatTurn, ProcessingJob]:
        thread = self.db.get(MemoryThread, payload.thread_id)
        if thread is None or thread.user_id != user_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thread not found")
        if not payload.prompt_text.strip() or not payload.reply_text.strip():
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Prompt and reply cannot be empty")

        duplicate_cutoff = utcnow() - timedelta(minutes=15)
        existing_turn = self.db.scalar(
            select(ChatTurn)
            .where(ChatTurn.thread_id == payload.thread_id)
            .where(ChatTurn.prompt_hash == payload.prompt_hash)
            .where(ChatTurn.reply_hash == payload.reply_hash)
            .where(ChatTurn.created_at >= duplicate_cutoff)
        )
        if existing_turn is not None:
            if existing_turn.processing_status in {"pending", "failed"}:
                existing_job = self.db.scalar(
                    select(ProcessingJob)
                    .where(ProcessingJob.entity_type == "chat_turn")
                    .where(ProcessingJob.entity_id == existing_turn.id)
                    .where(ProcessingJob.status.in_(["queued", "running"]))
                )
                if existing_job is not None:
                    logger.info(
                        "duplicate_chat_turn_job_reused",
                        extra={"thread_id": str(payload.thread_id), "entity_id": str(existing_turn.id)},
                    )
                    return existing_turn, existing_job
                existing_turn.processing_status = "pending"
                job = ProcessingJob(
                    job_type="chat_turn_processing",
                    entity_type="chat_turn",
                    entity_id=existing_turn.id,
                    status="queued",
                    correlation_id=correlation_id or uuid4(),
                    payload_snapshot=payload.model_dump(mode="json"),
                )
                self.db.add(job)
                self.db.commit()
                try:
                    process_chat_turn_task.delay(str(existing_turn.id), str(job.correlation_id))
                    logger.info(
                        "duplicate_chat_turn_requeued",
                        extra={"thread_id": str(payload.thread_id), "entity_id": str(existing_turn.id)},
                    )
                except Exception as exc:  # noqa: BLE001
                    existing_turn.processing_status = "failed"
                    job.status = "failed"
                    job.error_code = "enqueue_failed"
                    job.error_message = str(exc)[:1000]
                    self.db.commit()
                    logger.error(
                        "duplicate_chat_turn_requeue_failed",
                        extra={"thread_id": str(payload.thread_id), "entity_id": str(existing_turn.id), "error_message": str(exc)},
                    )
                return existing_turn, job
            logger.info("duplicate_chat_turn_ignored", extra={"thread_id": str(payload.thread_id), "entity_id": str(existing_turn.id)})
            job = ProcessingJob(
                job_type="chat_turn_processing",
                entity_type="chat_turn",
                entity_id=existing_turn.id,
                status="completed",
                correlation_id=correlation_id or uuid4(),
                error_code="duplicate",
                error_message="Duplicate chat turn ignored",
                payload_snapshot=payload.model_dump(mode="json"),
            )
            self.db.add(job)
            self.db.commit()
            return existing_turn, job

        turn = ChatTurn(user_id=user_id, **payload.model_dump())
        self.db.add(turn)
        job = ProcessingJob(
            job_type="chat_turn_processing",
            entity_type="chat_turn",
            entity_id=turn.id if turn.id else uuid4(),
            status="queued",
            correlation_id=correlation_id or uuid4(),
            payload_snapshot=payload.model_dump(mode="json"),
        )
        self.db.add(job)
        self.db.flush()
        job.entity_id = turn.id
        self.db.commit()
        try:
            process_chat_turn_task.delay(str(turn.id), str(job.correlation_id))
            logger.info("chat_turn_queued", extra={"thread_id": str(payload.thread_id), "entity_id": str(turn.id)})
        except Exception as exc:  # noqa: BLE001
            turn.processing_status = "failed"
            job.status = "failed"
            job.error_code = "enqueue_failed"
            job.error_message = str(exc)[:1000]
            self.db.commit()
            logger.error(
                "chat_turn_enqueue_failed",
                extra={"thread_id": str(payload.thread_id), "entity_id": str(turn.id), "error_message": str(exc)},
            )
        return turn, job

    def ingest_manual_selection(self, user_id: UUID, payload: ManualSelectionIngest, correlation_id: UUID | None = None) -> tuple[ManualSelection, ProcessingJob]:
        thread = self.db.get(MemoryThread, payload.thread_id)
        if thread is None or thread.user_id != user_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thread not found")
        if not payload.selected_text.strip():
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Selected text cannot be empty")

        existing_selection = self.db.scalar(
            select(ManualSelection)
            .where(ManualSelection.thread_id == payload.thread_id)
            .where(ManualSelection.selection_hash == payload.selection_hash)
        )
        if existing_selection is not None:
            if existing_selection.processing_status in {"pending", "failed"}:
                existing_job = self.db.scalar(
                    select(ProcessingJob)
                    .where(ProcessingJob.entity_type == "manual_selection")
                    .where(ProcessingJob.entity_id == existing_selection.id)
                    .where(ProcessingJob.status.in_(["queued", "running"]))
                )
                if existing_job is not None:
                    logger.info(
                        "duplicate_manual_selection_job_reused",
                        extra={"thread_id": str(payload.thread_id), "entity_id": str(existing_selection.id)},
                    )
                    return existing_selection, existing_job
                existing_selection.processing_status = "pending"
                job = ProcessingJob(
                    job_type="manual_selection_processing",
                    entity_type="manual_selection",
                    entity_id=existing_selection.id,
                    status="queued",
                    correlation_id=correlation_id or uuid4(),
                    payload_snapshot=payload.model_dump(mode="json"),
                )
                self.db.add(job)
                self.db.commit()
                try:
                    process_manual_selection_task.delay(str(existing_selection.id), str(job.correlation_id))
                    logger.info(
                        "duplicate_manual_selection_requeued",
                        extra={"thread_id": str(payload.thread_id), "entity_id": str(existing_selection.id)},
                    )
                except Exception as exc:  # noqa: BLE001
                    existing_selection.processing_status = "failed"
                    job.status = "failed"
                    job.error_code = "enqueue_failed"
                    job.error_message = str(exc)[:1000]
                    self.db.commit()
                    logger.error(
                        "duplicate_manual_selection_requeue_failed",
                        extra={"thread_id": str(payload.thread_id), "entity_id": str(existing_selection.id), "error_message": str(exc)},
                    )
                return existing_selection, job
            logger.info(
                "duplicate_manual_selection_ignored",
                extra={"thread_id": str(payload.thread_id), "entity_id": str(existing_selection.id)},
            )
            job = ProcessingJob(
                job_type="manual_selection_processing",
                entity_type="manual_selection",
                entity_id=existing_selection.id,
                status="completed",
                correlation_id=correlation_id or uuid4(),
                error_code="duplicate",
                error_message="Duplicate selection ignored",
                payload_snapshot=payload.model_dump(mode="json"),
            )
            self.db.add(job)
            self.db.commit()
            return existing_selection, job

        selection = ManualSelection(user_id=user_id, **payload.model_dump())
        self.db.add(selection)
        job = ProcessingJob(
            job_type="manual_selection_processing",
            entity_type="manual_selection",
            entity_id=selection.id if selection.id else uuid4(),
            status="queued",
            correlation_id=correlation_id or uuid4(),
            payload_snapshot=payload.model_dump(mode="json"),
        )
        self.db.add(job)
        self.db.flush()
        job.entity_id = selection.id
        self.db.commit()
        try:
            process_manual_selection_task.delay(str(selection.id), str(job.correlation_id))
            logger.info("manual_selection_queued", extra={"thread_id": str(payload.thread_id), "entity_id": str(selection.id)})
        except Exception as exc:  # noqa: BLE001
            selection.processing_status = "failed"
            job.status = "failed"
            job.error_code = "enqueue_failed"
            job.error_message = str(exc)[:1000]
            self.db.commit()
            logger.error(
                "manual_selection_enqueue_failed",
                extra={"thread_id": str(payload.thread_id), "entity_id": str(selection.id), "error_message": str(exc)},
            )
        return selection, job
