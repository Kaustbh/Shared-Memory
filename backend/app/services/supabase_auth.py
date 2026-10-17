from __future__ import annotations

from functools import lru_cache
from uuid import UUID

import jwt
from fastapi import HTTPException, status
from jwt import PyJWKClient
from jwt.exceptions import InvalidTokenError, PyJWKClientError

from app.core.config import Settings


ASYMMETRIC_JWT_ALGORITHMS = frozenset(
    {"RS256", "ES256", "ES384", "ES512", "PS256", "PS384", "PS512", "EDDSA"}
)


class SupabaseAuthVerifier:
    def __init__(self, settings: Settings):
        self.settings = settings

    @lru_cache(maxsize=1)
    def _jwks_client(self) -> PyJWKClient:
        return PyJWKClient(self.settings.supabase_jwks_url, cache_keys=True,       # Enables internal key caching
            lifespan=86400)      # Key cache lifespan in seconds (24 hours))

    def verify(self, access_token: str) -> UUID:
        try:
            header = jwt.get_unverified_header(access_token)
        except InvalidTokenError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc

        algorithm = str(header.get("alg") or "").upper()

        if algorithm == "HS256":
            try:
                payload = jwt.decode(
                    access_token,
                    self.settings.supabase_jwt_secret,  # Uses your secure private backend env secret string
                    algorithms=["HS256"],
                    audience=self.settings.supabase_jwt_audience,  # 🔒 Strict audience check preserved!
                )
                return UUID(str(payload["sub"]))
            except InvalidTokenError as exc:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc

        if algorithm in ASYMMETRIC_JWT_ALGORITHMS:

            try:
                signing_key = self._jwks_client().get_signing_key_from_jwt(access_token)
                payload = jwt.decode(
                    access_token,
                    signing_key.key,
                    algorithms=[algorithm],
                    issuer=self.settings.supabase_auth_issuer,
                    audience=self.settings.supabase_jwt_audience,
                )
                return UUID(str(payload["sub"]))
            except (InvalidTokenError, PyJWKClientError, KeyError, TypeError, ValueError) as exc:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc

        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")