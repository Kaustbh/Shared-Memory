from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import db_session, get_current_user
from app.models.atomic_memory import AtomicMemory
from app.models.thread_summary import ThreadSummary
from app.models.thread import MemoryThread
from app.schemas.memory import ManualMemoryCreate, MemoryRead, MemorySearchRequest, MemorySearchResponse, MemorySearchResult, ThreadSummaryRead
from app.core.config import get_settings
from app.services.memory_service import MemoryService

router = APIRouter(prefix="/memories", tags=["memories"])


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


@router.get("/threads/{thread_id}", response_model=list[MemoryRead])
def list_thread_memories(thread_id: UUID, db: Session = Depends(db_session), user=Depends(get_current_user)):
    thread = db.get(MemoryThread, thread_id)
    if thread is None or thread.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thread not found")
    memories = db.scalars(select(AtomicMemory).where(AtomicMemory.thread_id == thread_id).order_by(desc(AtomicMemory.last_updated_at))).all()
    return memories


@router.post("/threads/{thread_id}", response_model=MemoryRead, status_code=status.HTTP_201_CREATED)
def create_manual_memory(
    thread_id: UUID,
    payload: ManualMemoryCreate,
    db: Session = Depends(db_session),
    user=Depends(get_current_user),
):
    return MemoryService(db, get_settings()).create_manual_memory(thread_id, user.id, payload)
