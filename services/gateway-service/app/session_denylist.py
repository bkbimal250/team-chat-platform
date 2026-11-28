"""Gateway-side revoked-session check. Redis EXISTS only; no database."""

from __future__ import annotations

import asyncio
import base64
import json

PREFIX = "gc:revoked-session:"
CHECK_TIMEOUT_SECONDS = 1.0
ALLOW = "allow"
REVOKED = "revoked"
UNAVAILABLE = "unavailable"

_PUBLIC_AUTH_PREFIXES = (
    "/api/v1/auth/login",
    "/api/v1/auth/otp",
    "/api/v1/auth/registration",
    "/api/v1/auth/password",
    "/api/v1/auth/invitations",
    "/api/v1/auth/refresh",
)


def revoked_session_key(session_id: str) -> str:
    return f"{PREFIX}{session_id}"


def skips_session_denylist(path: str) -> bool:
    if path.startswith("/health"):
        return True
    if path.startswith("/api/v1/auth/qr"):
        return not path.rstrip("/").endswith("/authorize")
    return any(
        path == prefix or path.startswith(prefix + "/") for prefix in _PUBLIC_AUTH_PREFIXES
    )


def access_sid(authorization: str | None) -> str | None:
    if not authorization:
        return None
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    parts = token.strip().split(".")
    if len(parts) < 2:
        return None
    try:
        padded = parts[1] + "=" * ((4 - len(parts[1]) % 4) % 4)
        claims = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")))
    except Exception:
        return None
    sid = claims.get("sid")
    return str(sid) if sid else None


async def check_access_token(
    redis, authorization: str | None, path: str, *, required: bool = False
) -> str:
    if skips_session_denylist(path):
        return ALLOW
    sid = access_sid(authorization)
    if not sid:
        return ALLOW
    if redis is None:
        return UNAVAILABLE if required else ALLOW
    try:
        exists = await asyncio.wait_for(
            redis.exists(revoked_session_key(sid)),
            timeout=CHECK_TIMEOUT_SECONDS,
        )
    except Exception:
        return UNAVAILABLE if required else ALLOW
    return REVOKED if exists else ALLOW


async def is_revoked_access_token(redis, authorization: str | None, path: str) -> bool:
    return await check_access_token(redis, authorization, path) == REVOKED
