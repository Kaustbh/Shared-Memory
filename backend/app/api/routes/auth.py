from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.deps import db_session, get_current_user
from app.core.config import get_settings
from app.schemas.auth import LoginRequest, LogoutRequest, RefreshRequest, RegisterRequest, TokenPair, UserRead
from app.services.auth_service import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])
settings = get_settings()


@router.post("/register", response_model=TokenPair)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(db_session)) -> TokenPair:
    service = AuthService(db, settings)
    user = service.register(payload)
    access_token, refresh_token = service.issue_session(
        user, user_agent=request.headers.get("user-agent"), ip_address=request.client.host if request.client else None
    )
    return TokenPair(access_token=access_token, refresh_token=refresh_token, user=UserRead.model_validate(user))


@router.post("/login", response_model=TokenPair)
def login(payload: LoginRequest, request: Request, db: Session = Depends(db_session)) -> TokenPair:
    service = AuthService(db, settings)
    user, access_token, refresh_token = service.login(
        payload, user_agent=request.headers.get("user-agent"), ip_address=request.client.host if request.client else None
    )
    return TokenPair(access_token=access_token, refresh_token=refresh_token, user=UserRead.model_validate(user))


@router.post("/refresh", response_model=TokenPair)
def refresh(payload: RefreshRequest, request: Request, db: Session = Depends(db_session)) -> TokenPair:
    service = AuthService(db, settings)
    user, access_token, refresh_token = service.refresh(
        payload.refresh_token, user_agent=request.headers.get("user-agent"), ip_address=request.client.host if request.client else None
    )
    return TokenPair(access_token=access_token, refresh_token=refresh_token, user=UserRead.model_validate(user))


@router.post("/logout")
def logout(payload: LogoutRequest, db: Session = Depends(db_session)) -> dict[str, bool]:
    service = AuthService(db, settings)
    service.logout(payload.refresh_token)
    return {"ok": True}


@router.get("/me", response_model=UserRead)
def me(user=Depends(get_current_user)) -> UserRead:
    return UserRead.model_validate(user)
