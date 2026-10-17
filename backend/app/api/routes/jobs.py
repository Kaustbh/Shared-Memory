from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import db_session, get_current_user
from app.models.atomic_memory import AtomicMemory
from app.models.chat_turn import ChatTurn
from app.models.manual_selection import ManualSelection
from app.models.processing_job import ProcessingJob
from app.models.thread import MemoryThread
from app.schemas.job import JobRead

router = APIRouter(prefix="/jobs", tags=["jobs"])


@router.get("/{correlation_id}", response_model=JobRead)
def get_job(correlation_id: UUID, db: Session = Depends(db_session), user=Depends(get_current_user)):
    job = db.scalar(select(ProcessingJob).where(ProcessingJob.correlation_id == correlation_id))
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
    if job.entity_type == "chat_turn":
        turn = db.get(ChatTurn, job.entity_id)
        if turn is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
        thread = db.get(MemoryThread, turn.thread_id)
        if thread is None or thread.user_id != user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
    elif job.entity_type == "manual_selection":
        selection = db.get(ManualSelection, job.entity_id)
        if selection is None or selection.user_id != user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
    elif job.entity_type == "manual_memory":
        memory = db.get(AtomicMemory, job.entity_id)
        if memory is None or memory.user_id != user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
    else:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
    return job
