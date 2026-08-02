from __future__ import annotations

from functools import lru_cache

from uuid import UUID

import httpx
import jwt
from fastapi import HTTPException, status
from jwt import PyJWKClient
from jwt.exceptions import InvalidTokenError, PyJWKClientError

from app.core.config import Settings



class SupabaseAuthVerifier:
    def __init__(self, settings: Settings):
        self.settings = settings

    @lru_cache(maxsize=1)
    def _jwks_client(self) -> PyJWKClient:
        return PyJWKClient(self.settings.supabase_jwks_url)

    def verify(self, access_token: str) -> UUID:
        try:
            header = jwt.get_unverified_header(access_token)
        except InvalidTokenError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc

        algorithm = str(header.get("alg") or "").upper()
        if algorithm in {"RS256", "ES256", "ES384", "ES512", "PS256", "PS384", "PS512", "EDDSA"}:
            try:
                signing_key = self._jwks_client().get_signing_key_from_jwt(access_token)
                payload = jwt.decode(
                    access_token,
                    signing_key.key,
                    algorithms=[algorithm],
                    issuer=self.settings.supabase_auth_issuer,
                    options={"verify_aud": False},
                )
                return UUID(str(payload["sub"]))
            except PyJWKClientError:
                # The project may still be using HS256 or the JWKS endpoint may
                # be temporarily unavailable. Fall back to server-side verification.
                pass
            except InvalidTokenError as exc:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc

        return self._verify_with_auth_server(access_token)

    def _verify_with_auth_server(self, access_token: str) -> UUID:
        response = httpx.get(
            self.settings.supabase_user_url,
            headers={
                "apikey": self.settings.supabase_anon_key,
                "Authorization": f"Bearer {access_token}",
            },
            timeout=10.0,
        )
        if response.status_code != status.HTTP_200_OK:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

        payload = response.json()
        user_id = payload.get("id")
        if not user_id:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
        return UUID(str(user_id))
