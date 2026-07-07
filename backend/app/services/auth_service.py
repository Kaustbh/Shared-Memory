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

        # Find any existing active session for this exact device fingerprint.
        # Rotating it in-place on login prevents duplicate rows across re-logins.
        existing = self.db.scalar(
            select(UserSession).where(
                UserSession.user_id == user.id,
                UserSession.user_agent == user_agent,
                UserSession.ip_address == ip_address,
                UserSession.revoked_at.is_(None),
            )
        )

        access_token, refresh_token = self.issue_session(
            user,
            user_agent=user_agent,
            ip_address=ip_address,
            existing_session=existing,  # None → INSERT, existing row → UPDATE in-place
        )
        self.db.commit()
        self._audit(user.id, "login", {"user_agent": user_agent, "ip_address": ip_address})
        return user, access_token, refresh_token


    def issue_session(
        self,
        user: User,
        user_agent: str | None = None,
        ip_address: str | None = None,
        existing_session: UserSession | None = None,
    ) -> tuple[str, str]:
        """Create or rotate a session.

        If ``existing_session`` is provided the row is updated in-place (true
        upsert on a known primary key — no table scan, no race condition).
        Otherwise a brand-new row is inserted (first login on a new device).
        """
        new_token = create_refresh_token()
        new_hash = hash_token(new_token)
        new_expiry = utcnow() + timedelta(days=self.settings.refresh_token_expire_days)

        if existing_session is not None:
            # Atomic in-place update: touches exactly one row by PK.
            existing_session.refresh_token_hash = new_hash
            existing_session.expires_at = new_expiry
            existing_session.revoked_at = None
            existing_session.user_agent = user_agent
            existing_session.ip_address = ip_address
        else:
            existing_session = UserSession(
                user_id=user.id,
                refresh_token_hash=new_hash,
                user_agent=user_agent,
                ip_address=ip_address,
                expires_at=new_expiry,
            )
            self.db.add(existing_session)

        self.db.flush()  # write to DB inside the current transaction
        access_token = create_access_token(
            subject=str(user.id),
            secret_key=self.settings.secret_key,
            expires_delta=timedelta(minutes=self.settings.access_token_expire_minutes),
        )
        return access_token, new_token

    def refresh(self, refresh_token: str, user_agent: str | None = None, ip_address: str | None = None) -> tuple[User, str, str]:
        token_hash = hash_token(refresh_token)

        # Lock the row for update to prevent concurrent refreshes from racing.
        session = self.db.scalar(
            select(UserSession)
            .where(
                UserSession.refresh_token_hash == token_hash,
                UserSession.revoked_at.is_(None),
            )
            .with_for_update(skip_locked=True)  # concurrent refresh → 401, not corruption
        )
        if session is None or session.expires_at <= utcnow():
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

        user = self.db.get(User, session.user_id)
        if user is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

        # Rotate: reuse the exact same row (atomic upsert by PK)
        access_token, new_refresh_token = self.issue_session(
            user,
            user_agent=user_agent,
            ip_address=ip_address,
            existing_session=session,  # <- key: update THIS row, not some random one
        )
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
