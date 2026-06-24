from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import db_session, get_current_user
from app.models.thread import MemoryThread
from app.schemas.thread import ThreadCreate, ThreadRead, ThreadSourceLinkCreate, ThreadSourceLinkRead, ThreadUpdate
from app.services.thread_service import ThreadService

router = APIRouter(prefix="/threads", tags=["threads"])


@router.get("", response_model=list[ThreadRead])
def list_threads(db: Session = Depends(db_session), user=Depends(get_current_user)):
    return ThreadService(db).list_threads(user.id)


@router.post("", response_model=ThreadRead, status_code=status.HTTP_201_CREATED)
def create_thread(payload: ThreadCreate, db: Session = Depends(db_session), user=Depends(get_current_user)):
    return ThreadService(db).create_thread(user.id, payload)


@router.patch("/{thread_id}", response_model=ThreadRead)
def update_thread(thread_id: UUID, payload: ThreadUpdate, db: Session = Depends(db_session), user=Depends(get_current_user)):
    thread = db.get(MemoryThread, thread_id)
    if thread is None or thread.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thread not found")
    return ThreadService(db).update_thread(thread, payload)


@router.post("/{thread_id}/source-links", response_model=ThreadSourceLinkRead, status_code=status.HTTP_201_CREATED)
def add_source_link(
    thread_id: UUID, payload: ThreadSourceLinkCreate, db: Session = Depends(db_session), user=Depends(get_current_user)
):
    thread = db.get(MemoryThread, thread_id)
    if thread is None or thread.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thread not found")
    return ThreadService(db).add_source_link(thread_id, payload)

