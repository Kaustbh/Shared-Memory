from datetime import datetime
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, func, select, tuple_
from sqlalchemy.orm import Session

from app.api.deps import db_session, get_current_user
from app.models.atomic_memory import AtomicMemory
from app.models.processing_job import ProcessingJob
from app.models.thread_summary import ThreadSummary
from app.models.thread import MemoryThread
from app.schemas.memory import ManualMemoryCreate, MemoryPageRead, MemoryRead, MemorySearchRequest, MemorySearchResponse, MemorySearchResult, ThreadSummaryRead, ThreadContextRead
from app.core.config import get_settings
from app.services.memory_service import MemoryService
from app.workers.tasks import process_manual_memory_task

router = APIRouter(prefix="/memories", tags=["memories"])
INITIAL_MEMORY_PAGE_SIZE = 10
MAX_MEMORY_PAGE_SIZE = 50


def _encode_memory_cursor(memory: AtomicMemory) -> str:
    return f"{memory.first_seen_at.isoformat()}|{memory.id}"


def _decode_memory_cursor(cursor: str) -> tuple[datetime, UUID]:
    try:
        timestamp, memory_id = cursor.rsplit("|", 1)
        return datetime.fromisoformat(timestamp.replace("Z", "+00:00")), UUID(memory_id)
    except (AttributeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid memory cursor") from exc


def _memory_page(db: Session, thread_id: UUID, cursor: str | None, limit: int) -> MemoryPageRead:
    statement = select(AtomicMemory).where(AtomicMemory.thread_id == thread_id)
    if cursor:
        cursor_timestamp, cursor_id = _decode_memory_cursor(cursor)
        statement = statement.where(
            tuple_(AtomicMemory.first_seen_at, AtomicMemory.id) < tuple_(cursor_timestamp, cursor_id)
        )

    memories = db.scalars(
        statement.order_by(desc(AtomicMemory.first_seen_at), desc(AtomicMemory.id)).limit(limit)
    ).all()
    return MemoryPageRead(
        items=memories,
        next_cursor=_encode_memory_cursor(memories[-1]) if (memories and len(memories) == limit) else None,
    )


@router.post("/search", response_model=MemorySearchResponse)
def search(payload: MemorySearchRequest, db: Session = Depends(db_session), user=Depends(get_current_user)):
    service = MemoryService(db, get_settings())
    rows = service.search(payload, user.id)
    return MemorySearchResponse(
        items=[MemorySearchResult(memory=MemoryRead.model_validate(item["memory"]), score=item["score"]) for item in rows]
    )


@router.get("/threads/{thread_id}/summary", response_model=ThreadSummaryRead)
def thread_summary(thread_id: UUID, db: Session = Depends(db_session), user=Depends(get_current_user)):
    thread = db.get(MemoryThread, thread_id)
    if thread is None or thread.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thread not found")
    summary = db.scalar(select(ThreadSummary).where(ThreadSummary.thread_id == thread_id).order_by(desc(ThreadSummary.version)))
    if summary is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Summary not found")
    return summary

@router.get("/threads/{thread_id}/context", response_model=ThreadContextRead)
def thread_context(thread_id: UUID, db: Session = Depends(db_session), user=Depends(get_current_user)):
    thread = db.get(MemoryThread, thread_id)
    if thread is None or thread.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thread not found")

    summary = db.scalar(select(ThreadSummary).where(ThreadSummary.thread_id == thread_id).order_by(desc(ThreadSummary.version)))
    page = _memory_page(db, thread_id, cursor=None, limit=INITIAL_MEMORY_PAGE_SIZE)
    total_count = db.scalar(
        select(func.count()).select_from(AtomicMemory).where(AtomicMemory.thread_id == thread_id)
    ) or 0
    return ThreadContextRead(
        summary=summary,
        memories=page.items,
        total_count=total_count,
        next_cursor=page.next_cursor,
    )

@router.get("/threads/{thread_id}", response_model=MemoryPageRead)
def list_thread_memories(
    thread_id: UUID,
    cursor: str | None = Query(default=None, min_length=1, max_length=128),
    limit: int = Query(default=INITIAL_MEMORY_PAGE_SIZE, ge=1, le=MAX_MEMORY_PAGE_SIZE),
    db: Session = Depends(db_session),
    user=Depends(get_current_user),
):
    thread = db.get(MemoryThread, thread_id)
    if thread is None or thread.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thread not found")
    return _memory_page(db, thread_id, cursor=cursor, limit=limit)


@router.post("/threads/{thread_id}", response_model=MemoryRead, status_code=status.HTTP_201_CREATED)
def create_manual_memory(
    thread_id: UUID,
    payload: ManualMemoryCreate,
    db: Session = Depends(db_session),
    user=Depends(get_current_user),
):
    memory = MemoryService(db, get_settings()).create_manual_memory(thread_id, user.id, payload)
    job = ProcessingJob(
        job_type="manual_memory_embedding",
        entity_type="manual_memory",
        entity_id=memory.id,
        status="queued",
        correlation_id=uuid4(),
        payload_snapshot={"thread_id": str(thread_id), "memory_id": str(memory.id)},
    )
    db.add(job)
    db.commit()
    try:
        process_manual_memory_task.delay(str(memory.id), str(job.correlation_id))
    except Exception as exc:  # noqa: BLE001
        job.status = "failed"
        job.error_code = "enqueue_failed"
        job.error_message = str(exc)[:1000]
        db.commit()
    return memory
