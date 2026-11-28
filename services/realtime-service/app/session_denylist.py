"""Realtime revoked-session check. Redis EXISTS only; no database."""

from __future__ import annotations

import asyncio
from uuid import UUID

PREFIX = "gc:revoked-session:"
CHECK_TIMEOUT_SECONDS = 0.1
ALLOW = "allow"
REVOKED = "revoked"
UNAVAILABLE = "unavailable"


def revoked_session_key(session_id: UUID | str) -> str:
    return f"{PREFIX}{session_id}"


async def check_session(redis, session_id: UUID | str, *, required: bool = False) -> str:
    if session_id is None:
        return ALLOW
    if redis is None:
        return UNAVAILABLE if required else ALLOW
    try:
        exists = await asyncio.wait_for(
            redis.exists(revoked_session_key(session_id)),
            timeout=CHECK_TIMEOUT_SECONDS,
        )
    except Exception:
        return UNAVAILABLE
    return REVOKED if exists else ALLOW


async def session_token_is_revoked(redis, session_id: UUID | str) -> bool:
    return await check_session(redis, session_id) == REVOKED
