import base64
import json
from uuid import uuid4

import httpx
import pytest

from app.config import Settings
from app.main import create_app
from app.session_denylist import (
    ALLOW,
    UNAVAILABLE,
    access_sid,
    check_access_token,
    revoked_session_key,
    skips_session_denylist,
)


class MemoryRedis:
    def __init__(self):
        self.keys = set()

    async def exists(self, key):
        return 1 if key in self.keys else 0


class BrokenRedis:
    async def exists(self, key):
        raise RuntimeError("redis down")


def unsigned_jwt(sid: str) -> str:
    header = base64.urlsafe_b64encode(b'{"alg":"none"}').rstrip(b"=").decode()
    payload = base64.urlsafe_b64encode(json.dumps({"sid": sid}).encode()).rstrip(b"=").decode()
    return f"{header}.{payload}.sig"


def settings():
    return Settings(
        organization_url="http://organization.test",
        identity_url="http://identity.test",
        user_url="http://user.test",
        conversation_url="http://conversation.test",
        messaging_url="http://messaging.test",
        media_url="http://media.test",
        notification_url="http://notification.test",
    )


async def request(app, method: str, path: str, **kwargs) -> httpx.Response:
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="https://api.michat.in"
        ) as client:
            return await client.request(method, path, **kwargs)


def test_public_auth_skips_denylist():
    assert skips_session_denylist("/api/v1/auth/login") is True
    assert skips_session_denylist("/api/v1/auth/refresh") is True
    assert skips_session_denylist("/api/v1/auth/qr/challenges") is True
    assert skips_session_denylist("/api/v1/auth/qr/challenges/x/consume") is True
    assert skips_session_denylist("/api/v1/auth/qr/challenges/x/authorize") is False
    assert skips_session_denylist("/api/v1/auth/me") is False
    assert skips_session_denylist("/api/v1/users/me") is False


def test_access_sid_reads_unverified_payload():
    sid = str(uuid4())
    assert access_sid(f"Bearer {unsigned_jwt(sid)}") == sid
    assert access_sid("Bearer not-a-jwt") is None
    assert access_sid(None) is None


@pytest.mark.asyncio
async def test_revoked_session_is_blocked_without_upstream():
    sid = str(uuid4())
    redis = MemoryRedis()
    redis.keys.add(revoked_session_key(sid))
    seen = []

    async def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"ok": True})

    response = await request(
        create_app(settings(), httpx.MockTransport(handler), redis=redis),
        "GET",
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {unsigned_jwt(sid)}"},
    )
    assert response.status_code == 401
    assert response.json()["code"] == "SESSION_REVOKED"
    assert seen == []


@pytest.mark.asyncio
async def test_public_login_is_not_blocked_by_denylist():
    sid = str(uuid4())
    redis = MemoryRedis()
    redis.keys.add(revoked_session_key(sid))
    seen = []

    async def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"ok": True})

    response = await request(
        create_app(settings(), httpx.MockTransport(handler), redis=redis),
        "POST",
        "/api/v1/auth/login",
        json={"email": "a@b.c", "password": "secret"},
        headers={"Authorization": f"Bearer {unsigned_jwt(sid)}"},
    )
    assert response.status_code == 200
    assert len(seen) == 1


@pytest.mark.asyncio
async def test_redis_outage_fails_closed_in_production():
    token = f"Bearer {unsigned_jwt(str(uuid4()))}"
    assert (
        await check_access_token(
            BrokenRedis(),
            token,
            "/api/v1/users/me",
            required=True,
        )
        == UNAVAILABLE
    )
    assert (
        await check_access_token(
            BrokenRedis(),
            token,
            "/api/v1/conversations",
        )
        == ALLOW
    )


@pytest.mark.asyncio
async def test_redis_outage_does_not_block_local_protected_requests():
    seen = []

    async def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"ok": True})

    response = await request(
        create_app(settings(), httpx.MockTransport(handler), redis=BrokenRedis()),
        "GET",
        "/api/v1/conversations",
        headers={"Authorization": f"Bearer {unsigned_jwt(str(uuid4()))}"},
    )
    assert response.status_code == 200
    assert len(seen) == 1


@pytest.mark.asyncio
async def test_missing_redis_allows_unverified_tokens_outside_production():
    assert (
        await check_access_token(
            None,
            f"Bearer {unsigned_jwt(str(uuid4()))}",
            "/api/v1/users/me",
        )
        == ALLOW
    )
    assert (
        await check_access_token(
            None,
            f"Bearer {unsigned_jwt(str(uuid4()))}",
            "/api/v1/users/me",
            required=True,
        )
        == UNAVAILABLE
    )
