from sqlalchemy import desc, select
from sqlalchemy.orm import Session
from fastapi import HTTPException, status

from app.models.thread import MemoryThread, ThreadSourceLink
from app.models.audit_log import AuditLog
from app.schemas.thread import ThreadCreate, ThreadSourceLinkCreate, ThreadUpdate

ALLOWED_THREAD_STATUSES = {"active", "archived"}


class ThreadService:
    def __init__(self, db: Session):
        self.db = db

    def list_threads(self, user_id):
        return self.db.scalars(
            select(MemoryThread).where(MemoryThread.user_id == user_id).order_by(desc(MemoryThread.updated_at))
        ).all()

    def create_thread(self, user_id, payload: ThreadCreate) -> MemoryThread:
        title = payload.title.strip()
        if not title:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Thread title cannot be empty")
        thread = MemoryThread(
            user_id=user_id,
            title=title,
            description=payload.description,
            color=payload.color,
            status="active",
        )
        self.db.add(thread)
        self.db.commit()
        self.db.refresh(thread)
        self._audit(user_id, "create", "memory_thread", thread.id, {"title": thread.title, "color": thread.color})
        return thread

    def update_thread(self, thread: MemoryThread, payload: ThreadUpdate) -> MemoryThread:
        if payload.title is not None:
            title = payload.title.strip()
            if not title:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Thread title cannot be empty")
            thread.title = title
        if payload.description is not None:
            thread.description = payload.description
        if payload.status is not None:
            if payload.status not in ALLOWED_THREAD_STATUSES:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid thread status")
            thread.status = payload.status
        if getattr(payload, "color", None) is not None:
            thread.color = payload.color
        self.db.commit()
        self.db.refresh(thread)
        self._audit(thread.user_id, "update", "memory_thread", thread.id, payload.model_dump(exclude_none=True))
        return thread

    def add_source_link(self, thread_id, payload: ThreadSourceLinkCreate) -> ThreadSourceLink:
        link = ThreadSourceLink(thread_id=thread_id, **payload.model_dump())
        self.db.add(link)
        self.db.commit()
        self.db.refresh(link)
        thread = self.db.get(MemoryThread, thread_id)
        if thread is not None:
            self._audit(thread.user_id, "create", "thread_source_link", link.id, payload.model_dump(exclude_none=True))
        return link

    def _audit(self, user_id, action: str, entity_type: str, entity_id, metadata_json: dict | None = None) -> None:
        self.db.add(
            AuditLog(
                user_id=user_id,
                action=action,
                entity_type=entity_type,
                entity_id=entity_id,
                metadata_json=metadata_json,
            )
        )
        self.db.commit()
