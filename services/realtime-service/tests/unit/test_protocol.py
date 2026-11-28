from uuid import uuid4

import pytest

from app import main
from app.auth import Principal
from app.authorization import StaticAuthorizer
from app.core import ProtocolError
from app.main import client_event, registry


@pytest.mark.asyncio
async def test_ping_subscribe_and_unsubscribe_protocol():
    connection = await registry.register(Principal(uuid4(), uuid4(), uuid4(), uuid4(), uuid4()))
    conversation = uuid4()
    main.authorizer = StaticAuthorizer(
        {(connection.principal.organization_id, connection.principal.member_id, conversation)}
    )
    assert await client_event(connection, {"version": 1, "type": "ping"}) == {
        "version": 1,
        "type": "pong",
    }
    await client_event(
        connection, {"version": 1, "type": "subscribe", "conversation_id": str(conversation)}
    )
    assert conversation in connection.subscriptions
    await client_event(
        connection, {"version": 1, "type": "unsubscribe", "conversation_id": str(conversation)}
    )
    assert conversation not in connection.subscriptions


@pytest.mark.asyncio
async def test_invalid_protocol_is_rejected():
    connection = await registry.register(Principal(uuid4(), uuid4(), uuid4(), uuid4(), uuid4()))
    with pytest.raises(ProtocolError):
        await client_event(connection, {"version": 1, "type": "unknown"})


@pytest.mark.asyncio
async def test_presence_subscribe_omits_forbidden_identities(monkeypatch):
    connection = await registry.register(Principal(uuid4(), uuid4(), uuid4(), uuid4(), uuid4()))
    target = uuid4()

    async def deny(*_args, **_kwargs):
        raise ProtocolError("PRESENCE_FORBIDDEN", "Presence is unavailable.")

    monkeypatch.setattr(main.presence_service, "authorize_watch", deny)
    result = await client_event(
        connection,
        {
            "version": 1,
            "type": "presence.subscribe",
            "identity_ids": [str(target)],
        },
    )
    assert result["type"] == "presence.snapshot.v1"
    assert result["identities"] == [
        {"identity_id": str(target), "online": False}
    ]
    assert "last_seen_at" not in result["identities"][0]
    assert target not in connection.presence_watches


@pytest.mark.asyncio
async def test_presence_subscribe_hides_last_seen_when_not_allowed(monkeypatch):
    connection = await registry.register(Principal(uuid4(), uuid4(), uuid4(), uuid4(), uuid4()))
    target = uuid4()

    async def allow_online_only(*_args, **_kwargs):
        return False

    async def snapshot(identity_id, *, allow_last_seen=False):
        result = {"identity_id": str(identity_id), "online": False}
        if allow_last_seen:
            result["last_seen_at"] = "2026-01-01T00:00:00+00:00"
        return result

    monkeypatch.setattr(main.presence_service, "authorize_watch", allow_online_only)
    monkeypatch.setattr(main.presence_service, "snapshot", snapshot)
    result = await client_event(
        connection,
        {
            "version": 1,
            "type": "presence.subscribe",
            "identity_ids": [str(target)],
        },
    )
    assert result["identities"][0]["online"] is False
    assert "last_seen_at" not in result["identities"][0]
    assert target in connection.presence_watches
