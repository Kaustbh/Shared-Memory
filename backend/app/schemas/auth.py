from uuid import UUID

from pydantic import BaseModel, EmailStr, Field

from app.schemas.common import ORMBase, Timestamped


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class RefreshRequest(BaseModel):
    refresh_token: str


class LogoutRequest(BaseModel):
    refresh_token: str


class UserRead(Timestamped):
    id: UUID
    auth_provider: str
    auth_provider_user_id: str
    email: str | None
    plan: str


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserRead

