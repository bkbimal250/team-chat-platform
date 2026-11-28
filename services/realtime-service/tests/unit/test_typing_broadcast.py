import asyncio
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.auth import Principal
from app.registry import Registry
from app.typing import TypingBroadcaster


@pytest.mark.asyncio
@pytest.mark.parametrize("personal", [False, True])
async def test_typing_is_tenant_scoped_authorized_and_excludes_sender(personal):
    registry = Registry()
    org, cid = (None if personal else uuid4()), uuid4()
    sender = await registry.register(Principal(uuid4(), uuid4(), uuid4(), org, uuid4()))
    peer = await registry.register(Principal(uuid4(), uuid4(), uuid4(), org, uuid4()))
    foreign = await registry.register(Principal(uuid4(), uuid4(), uuid4(), uuid4(), uuid4()))
    denied = await registry.register(Principal(uuid4(), uuid4(), uuid4(), org, uuid4()))
    elsewhere = await registry.register(Principal(uuid4(), uuid4(), uuid4(), org, uuid4()))
    for connection in (sender, peer, foreign, denied):
        await registry.subscribe(connection, cid)

    async def authorize(principal, conversation):
        if principal.member_id == denied.principal.member_id:
            raise ValueError("Not a participant")
        assert conversation == cid

    broadcast = TypingBroadcaster(registry, authorize, ttl=0.01)
    await broadcast.update(sender, cid, True)
    assert (await peer.queue.get())["payload"]["active"] is True
    assert (
        sender.queue.empty()
        and foreign.queue.empty()
        and denied.queue.empty()
        and elsewhere.queue.empty()
    )
    await asyncio.sleep(0.03)
    assert (await peer.queue.get())["payload"]["active"] is False
    assert not registry.typing and not broadcast.tasks
    await broadcast.close()


@pytest.mark.asyncio
async def test_typing_disconnect_clears_ephemeral_state():
    registry = Registry()
    connection = await registry.register(Principal(uuid4(), uuid4(), uuid4(), uuid4(), uuid4()))
    cid = uuid4()
    broadcaster = TypingBroadcaster(registry, AsyncMock())
    await broadcaster.update(connection, cid, True)
    await broadcaster.remove(connection)
    assert not registry.typing and not broadcaster.tasks
    await broadcaster.close()


@pytest.mark.asyncio
async def test_typing_remains_active_until_last_session_stops():
    registry = Registry()
    org, member, cid = uuid4(), uuid4(), uuid4()
    first = await registry.register(Principal(uuid4(), uuid4(), uuid4(), org, member))
    second = await registry.register(Principal(uuid4(), uuid4(), uuid4(), org, member))
    peer = await registry.register(Principal(uuid4(), uuid4(), uuid4(), org, uuid4()))
    for connection in (first, second, peer):
        await registry.subscribe(connection, cid)
    broadcaster = TypingBroadcaster(registry, AsyncMock(), ttl=1)
    await broadcaster.update(first, cid, True)
    assert (await peer.queue.get())["payload"]["active"] is True
    await broadcaster.update(second, cid, True)
    assert (await peer.queue.get())["payload"]["active"] is True
    await broadcaster.remove(first)
    await registry.remove(first.id)
    assert registry.typing and peer.queue.empty()
    await broadcaster.stop(second, cid)
    assert (await peer.queue.get())["payload"]["active"] is False
    assert not registry.typing
    await broadcaster.close()


@pytest.mark.asyncio
async def test_typing_across_instances_does_not_stop_while_other_device_is_active():
    from types import SimpleNamespace

    class Claims:
        def __init__(self):
            self.rows = {}

        async def zadd(self, key, values):
            self.rows.setdefault(key, {}).update(values)

        async def zrem(self, key, member):
            self.rows.get(key, {}).pop(member, None)

        async def zremrangebyscore(self, key, _minimum, maximum):
            self.rows[key] = {
                member: expiry
                for member, expiry in self.rows.get(key, {}).items()
                if expiry > maximum
            }

        async def zcard(self, key):
            return len(self.rows.get(key, {}))

        async def expire(self, *_args):
            return True

    redis = Claims()
    org, member, cid = uuid4(), uuid4(), uuid4()
    broadcasters = []
    connections = []
    for _ in range(2):
        registry = Registry(metadata_registry=SimpleNamespace(redis=redis, register=AsyncMock()))
        connection = await registry.register(Principal(uuid4(), uuid4(), uuid4(), org, member))
        broadcaster = TypingBroadcaster(registry, AsyncMock())
        broadcaster.broadcast = AsyncMock()
        broadcasters.append(broadcaster)
        connections.append(connection)
    first, second = broadcasters
    await first.update(connections[0], cid, True)
    await second.update(connections[1], cid, True)
    await first.stop(connections[0], cid)
    assert not any(call.args[2] is False for call in first.broadcast.await_args_list)
    await second.stop(connections[1], cid)
    assert second.broadcast.await_args_list[-1].args[2] is False
    await first.close()
    await second.close()


@pytest.mark.asyncio
async def test_typing_remote_fanout_uses_existing_instance_channel():
    import json
    from types import SimpleNamespace

    registry = Registry(instance_id="source")
    org, cid = uuid4(), uuid4()
    sender = await registry.register(Principal(uuid4(), uuid4(), uuid4(), org, uuid4()))
    target = SimpleNamespace(
        id="remote-connection",
        instance_id="remote",
        principal=Principal(uuid4(), uuid4(), uuid4(), org, uuid4()),
    )
    metadata = SimpleNamespace(
        recipients=AsyncMock(return_value=[target]), redis=SimpleNamespace(publish=AsyncMock())
    )
    registry.metadata_registry = metadata
    authorize = AsyncMock()
    broadcaster = TypingBroadcaster(registry, authorize)
    await broadcaster.broadcast(sender, cid, True)
    channel, body = metadata.redis.publish.call_args.args
    assert channel == "realtime:instance:remote:deliveries"
    payload = json.loads(body)
    assert payload["organization_id"] == str(org) and payload["connection_id"] == target.id
    assert payload["event"]["payload"]["conversation_id"] == str(cid)
    authorize.assert_awaited_once_with(target.principal, cid)
    await broadcaster.close()
