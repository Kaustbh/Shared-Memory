from uuid import UUID

from app.schemas.common import ORMBase


class JobRead(ORMBase):
    id: UUID
    job_type: str
    entity_type: str
    entity_id: UUID
    status: str
    retry_count: int
    error_code: str | None
    error_message: str | None
    correlation_id: UUID
