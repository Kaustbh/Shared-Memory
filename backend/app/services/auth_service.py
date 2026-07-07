from datetime import timedelta

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import (
    create_access_token,
    create_refresh_token,
    hash_token,
    hash_password,
    verify_password,
    utcnow,
)
from app.models.audit_log import AuditLog
from app.models.session import UserSession
from app.models.user import User
from app.schemas.auth import LoginRequest, RefreshRequest, RegisterRequest


class AuthService:
    def __init__(self, db: Session, settings: Settings):
        self.db = db
        self.settings = settings

    def register(self, payload: RegisterRequest) -> User:
        email = payload.email.strip().lower()
        existing = self.db.scalar(select(User).where(User.email == email))
        if existing:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already in use")

        user = User(
            auth_provider="local",
            auth_provider_user_id=email,
            email=email,
            password_hash=hash_password(payload.password),
            plan="free",
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        self._audit(user.id, "register", {"email": email})
        return user

    def login(self, payload: LoginRequest, user_agent: str | None = None, ip_address: str | None = None) -> tuple[User, str, str]:
        email = payload.email.strip().lower()
        user = self.db.scalar(select(User).where(User.email == email))
        if user is None or user.password_hash is None or not verify_password(payload.password, user.password_hash):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
        access_token, refresh_token = self.issue_session(user, user_agent=user_agent, ip_address=ip_address)
        self._audit(user.id, "login", {"user_agent": user_agent, "ip_address": ip_address})
        return user, access_token, refresh_token

    def issue_session(self, user: User, user_agent: str | None = None, ip_address: str | None = None) -> tuple[str, str]:
        refresh_token = create_refresh_token()
        
        # Upsert pattern: Try to find an existing session for this device
        # session = self.db.scalar(
        #     select(UserSession).where(
        #         UserSession.user_id == user.id,
        #         UserSession.user_agent == user_agent,
        #         UserSession.ip_address == ip_address
        #     )
        # )

        session = self.db.scalar(
            select(UserSession).where(
                UserSession.user_id == user.id,
            )
        )
        
        if session:
            # Update the existing session in-place
            session.refresh_token_hash = hash_token(refresh_token)
            session.expires_at = utcnow() + timedelta(days=self.settings.refresh_token_expire_days)
            session.revoked_at = None
        else:
            # Insert a new session
            session = UserSession(
                user_id=user.id,
                refresh_token_hash=hash_token(refresh_token),
                user_agent=user_agent,
                ip_address=ip_address,
                expires_at=utcnow() + timedelta(days=self.settings.refresh_token_expire_days),
            )
            self.db.add(session)
            
        self.db.commit()
        access_token = create_access_token(
            subject=str(user.id),
            secret_key=self.settings.secret_key,
            expires_delta=timedelta(minutes=self.settings.access_token_expire_minutes),
        )
        return access_token, refresh_token

    def refresh(self, refresh_token: str, user_agent: str | None = None, ip_address: str | None = None) -> tuple[User, str, str]:
        token_hash = hash_token(refresh_token)
        session = self.db.scalar(select(UserSession).where(UserSession.refresh_token_hash == token_hash))
        if session is None or session.revoked_at is not None or session.expires_at <= utcnow():
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

        user = self.db.get(User, session.user_id)
        if user is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

        session.revoked_at = utcnow()
        self.db.flush()
        access_token, new_refresh_token = self.issue_session(user, user_agent=user_agent, ip_address=ip_address)
        self.db.commit()
        return user, access_token, new_refresh_token

    def logout(self, refresh_token: str) -> None:
        token_hash = hash_token(refresh_token)
        session = self.db.scalar(select(UserSession).where(UserSession.refresh_token_hash == token_hash))
        if session is not None:
            session.revoked_at = utcnow()
            self._audit(session.user_id, "logout", {"session_id": str(session.id)})
            self.db.commit()

    def _audit(self, user_id, action: str, metadata_json: dict | None = None) -> None:
        self.db.add(
            AuditLog(
                user_id=user_id,
                action=action,
                entity_type="auth",
                entity_id=user_id,
                metadata_json=metadata_json,
            )
        )
        self.db.commit()
