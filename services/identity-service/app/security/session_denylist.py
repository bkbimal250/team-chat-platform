"""Redis denylist for revoked sessions. One SET on revoke; gateway/realtime GET."""

from __future__ import annotations

import asyncio
from uuid import UUID

PREFIX = "gc:revoked-session:"
WRITE_TIMEOUT_SECONDS = 0.2

_redis = None


def revoked_session_key(session_id: UUID | str) -> str:
    return f"{PREFIX}{session_id}"


def bind_session_denylist(redis) -> None:
    global _redis
    _redis = redis


async def mark_session_revoked(session_id: UUID | str, ttl_seconds: int) -> None:
    client = _redis
    if client is None or session_id is None:
        return
    try:
        await asyncio.wait_for(
            client.set(revoked_session_key(session_id), "1", ex=max(int(ttl_seconds), 1)),
            timeout=WRITE_TIMEOUT_SECONDS,
        )
    except Exception:
        return


async def session_is_revoked(session_id: UUID | str) -> bool:
    client = _redis
    if client is None or session_id is None:
        return False
    try:
        return bool(await client.exists(revoked_session_key(session_id)))
    except Exception:
        return False
