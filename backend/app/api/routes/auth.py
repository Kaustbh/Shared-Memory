from fastapi import APIRouter, Depends

from app.api.deps import get_current_user
from app.schemas.auth import UserRead

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/me", response_model=UserRead)
def me(user=Depends(get_current_user)) -> UserRead:
    return UserRead.model_validate(user)
