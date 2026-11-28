from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.models.models import SessionStatus
from app.security.session_denylist import (
    bind_session_denylist,
    mark_session_revoked,
    revoked_session_key,
    session_is_revoked,
)
from app.services.session_service import SessionService


class MemoryRedis:
    def __init__(self):
        self.values = {}

    async def set(self, key, value, ex=None):
        self.values[key] = value

    async def exists(self, key):
        return 1 if key in self.values else 0


class BrokenRedis:
    async def set(self, key, value, ex=None):
        raise RuntimeError("redis down")

    async def exists(self, key):
        raise RuntimeError("redis down")


@pytest.mark.asyncio
async def test_mark_and_lookup_use_shared_key():
    store = MemoryRedis()
    bind_session_denylist(store)
    sid = uuid4()
    await mark_session_revoked(sid, 60)
    assert revoked_session_key(sid) in store.values
    assert await session_is_revoked(sid) is True
    assert await session_is_revoked(uuid4()) is False
    bind_session_denylist(None)


@pytest.mark.asyncio
async def test_denylist_fails_open_when_redis_is_down():
    bind_session_denylist(BrokenRedis())
    await mark_session_revoked(uuid4(), 60)
    assert await session_is_revoked(uuid4()) is False
    bind_session_denylist(None)


@pytest.mark.asyncio
async def test_revoke_session_writes_denylist(monkeypatch):
    store = MemoryRedis()
    bind_session_denylist(store)
    monkeypatch.setattr("app.services.session_service.audit_and_event", AsyncMock())
    session = SimpleNamespace(
        id=uuid4(),
        status=SessionStatus.ACTIVE,
        revoked_at=None,
        refresh_family_id=uuid4(),
        identity_id=uuid4(),
        organization_id=None,
        member_id=None,
        device_id=uuid4(),
    )

    class Db:
        async def execute(self, statement):
            assert statement is not None
            return None

    await SessionService().revoke_session(Db(), session, "corr", "127.0.0.1")
    assert session.status == SessionStatus.REVOKED
    assert revoked_session_key(session.id) in store.values
    bind_session_denylist(None)
