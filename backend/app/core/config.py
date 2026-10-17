from functools import lru_cache
from importlib.util import find_spec
from typing import List
from urllib.parse import quote

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_database_url(raw_url: str) -> str:
    raw_url = raw_url.strip()
    if "://" not in raw_url:
        return raw_url

    scheme, remainder = raw_url.split("://", 1)
    if "@" not in remainder:
        return raw_url

    auth_part, host_part = remainder.rsplit("@", 1)
    if ":" in auth_part:
        username, password = auth_part.split(":", 1)
        auth_part = f"{username}:{quote(password, safe='')}"

    if scheme in {"postgresql", "postgres"}:
        if find_spec("psycopg") is not None:
            scheme = "postgresql+psycopg"
        elif find_spec("psycopg2") is not None:
            scheme = "postgresql+psycopg2"

    return f"{scheme}://{auth_part}@{host_part}"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "shared-memory-api"
    environment: str = "local"
    debug: bool = False
    api_prefix: str = "/api/v1"
    database_url: str
    database_pool_size: int = Field(default=10, gt=0)
    database_max_overflow: int = Field(default=5, ge=0)
    database_pool_timeout_seconds: int = Field(default=60, gt=0)
    database_pool_recycle_seconds: int = Field(default=1800, gt=0)
    database_connect_timeout_seconds: int = Field(default=60, gt=0)
    supabase_jwt_secret: str
    supabase_jwt_audience: str
    supabase_url: str
    supabase_anon_key: str
    redis_url: str
    sentry_dsn: str = ""
    gemini_api_key1: str = ""
    gemini_api_key2: str = ""
    gemini_api_key3: str = ""
    gemini_model_name: str = "gemini-2.5-flash"
    embedding_model_name: str = "all-MiniLM-L6-v2"
    embedding_dimension: int = 384
    gemini_timeout_seconds: int = 60
    default_cors_origins: str

    @property
    def cors_origins(self) -> List[str]:
        return [origin.strip() for origin in self.default_cors_origins.split(",") if origin.strip()]

    @property
    def cors_origin_regex(self) -> str:
        return r"^(chrome|moz|edge)-extension://.*$|^safari-web-extension://.*$"

    @property
    def sqlalchemy_database_url(self) -> str:
        return normalize_database_url(self.database_url)

    @property
    def supabase_auth_issuer(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/auth/v1"

    @property
    def supabase_jwks_url(self) -> str:
        return f"{self.supabase_auth_issuer}/.well-known/jwks.json"

    @property
    def supabase_user_url(self) -> str:
        return f"{self.supabase_auth_issuer}/user"

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
