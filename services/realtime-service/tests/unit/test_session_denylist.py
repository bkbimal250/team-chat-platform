from uuid import uuid4

import pytest

from app.session_denylist import (
    ALLOW,
    REVOKED,
    UNAVAILABLE,
    check_session,
    revoked_session_key,
    session_token_is_revoked,
)


class MemoryRedis:
    def __init__(self):
        self.keys = set()

    async def exists(self, key):
        return 1 if key in self.keys else 0


class BrokenRedis:
    async def exists(self, key):
        raise RuntimeError("redis down")


@pytest.mark.asyncio
async def test_revoked_session_is_detected():
    sid = uuid4()
    redis = MemoryRedis()
    redis.keys.add(revoked_session_key(sid))
    assert await session_token_is_revoked(redis, sid) is True
    assert await session_token_is_revoked(redis, uuid4()) is False


@pytest.mark.asyncio
async def test_missing_or_broken_redis_is_unavailable_when_required():
    assert await check_session(None, uuid4()) == ALLOW
    assert await check_session(None, uuid4(), required=True) == UNAVAILABLE
    assert await check_session(BrokenRedis(), uuid4()) == UNAVAILABLE
    assert await session_token_is_revoked(BrokenRedis(), uuid4()) is False
    assert await check_session(MemoryRedis(), uuid4()) == ALLOW
    sid = uuid4()
    redis = MemoryRedis()
    redis.keys.add(revoked_session_key(sid))
    assert await check_session(redis, sid) == REVOKED
