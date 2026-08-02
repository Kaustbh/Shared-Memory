from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import Settings


class AuthService:
    def __init__(self, db: Session, settings: Settings):
        self.db = db
        self.settings = settings

    def register(self, *_args, **_kwargs):  # pragma: no cover - legacy compatibility
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="Supabase Auth is now handled by the extension")

    def login(self, *_args, **_kwargs):  # pragma: no cover - legacy compatibility
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="Supabase Auth is now handled by the extension")

    def refresh(self, *_args, **_kwargs):  # pragma: no cover - legacy compatibility
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="Supabase Auth is now handled by the extension")

    def logout(self, *_args, **_kwargs):  # pragma: no cover - legacy compatibility
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="Supabase Auth is now handled by the extension")

