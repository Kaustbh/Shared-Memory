from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import db_session, get_current_user
from app.schemas.capture import ChatTurnIngest, ManualSelectionIngest, ProcessingAck
from app.services.capture_service import CaptureService

router = APIRouter(prefix="/capture", tags=["capture"])


@router.post("/turns", response_model=ProcessingAck, status_code=202)
def ingest_turn(payload: ChatTurnIngest, db: Session = Depends(db_session), user=Depends(get_current_user)):
    turn, job = CaptureService(db).ingest_chat_turn(user.id, payload)
    return ProcessingAck(id=turn.id, status=job.status, correlation_id=job.correlation_id)


@router.post("/selections", response_model=ProcessingAck, status_code=202)
def ingest_selection(payload: ManualSelectionIngest, db: Session = Depends(db_session), user=Depends(get_current_user)):
    selection, job = CaptureService(db).ingest_manual_selection(user.id, payload)
    return ProcessingAck(id=selection.id, status=job.status, correlation_id=job.correlation_id)

