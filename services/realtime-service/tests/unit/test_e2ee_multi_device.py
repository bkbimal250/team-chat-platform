from uuid import uuid4

import pytest

from app.auth import Principal
from app.e2ee_distribution import E2eeDistributionBroadcaster
from app.e2ee_envelope import MISSING_DEVICE_COPY
from app.events import EventConsumer
from app.registry import Registry


@pytest.mark.asyncio
async def test_message_created_scopes_ciphertext_per_device():
    registry = Registry()
    org, conversation = uuid4(), uuid4()
    device_a, device_b = uuid4(), uuid4()
    conn_a = await registry.register(Principal(uuid4(), uuid4(), device_a, org, uuid4()))
    conn_b = await registry.register(Principal(uuid4(), uuid4(), device_b, org, uuid4()))
    await registry.subscribe(conn_a, conversation)
    await registry.subscribe(conn_b, conversation)
    event = {
        "event_id": str(uuid4()),
        "event_type": "message.created.v1",
        "organization_id": str(org),
        "payload": {
            "conversation_id": str(conversation),
            "e2ee": {
                "mode": "direct",
                "message_type": 2,
                "ciphertext": "cipher-a",
                "device_payloads": [
                    {
                        "device_id": str(device_a),
                        "message_type": 2,
                        "ciphertext": "cipher-a",
                    },
                    {
                        "device_id": str(device_b),
                        "message_type": 2,
                        "ciphertext": "cipher-b",
                    },
                ],
            },
        },
    }
    assert await EventConsumer(registry).process(event)
    payload_a = conn_a.queue.get_nowait()["payload"]["e2ee"]
    payload_b = conn_b.queue.get_nowait()["payload"]["e2ee"]
    assert payload_a["ciphertext"] == "cipher-a"
    assert payload_a["device_payloads"][0]["device_id"] == str(device_a)
    assert payload_b["ciphertext"] == "cipher-b"
    assert payload_b["device_payloads"][0]["device_id"] == str(device_b)


@pytest.mark.asyncio
async def test_offline_device_without_copy_is_marked_missing():
    registry = Registry()
    org, conversation = uuid4(), uuid4()
    device = uuid4()
    conn = await registry.register(Principal(uuid4(), uuid4(), device, org, uuid4()))
    await registry.subscribe(conn, conversation)
    event = {
        "event_id": str(uuid4()),
        "event_type": "message.created.v1",
        "organization_id": str(org),
        "payload": {
            "conversation_id": str(conversation),
            "e2ee": {
                "mode": "direct",
                "message_type": 2,
                "ciphertext": "other-device",
                "device_payloads": [
                    {
                        "device_id": str(uuid4()),
                        "message_type": 2,
                        "ciphertext": "other-device",
                    }
                ],
            },
        },
    }
    assert await EventConsumer(registry).process(event)
    scoped = conn.queue.get_nowait()["payload"]["e2ee"]
    assert scoped["unavailable_reason"] == MISSING_DEVICE_COPY
    assert scoped["device_payloads"] == []


@pytest.mark.asyncio
async def test_sender_key_distribution_reaches_senders_other_device():
    registry = Registry()
    org, conversation = uuid4(), uuid4()
    identity, member = uuid4(), uuid4()
    origin = await registry.register(Principal(identity, uuid4(), uuid4(), org, member))
    linked = await registry.register(Principal(identity, uuid4(), uuid4(), org, member))
    peer = await registry.register(Principal(uuid4(), uuid4(), uuid4(), org, uuid4()))
    for connection in (origin, linked, peer):
        await registry.subscribe(connection, conversation)

    async def allow(*_):
        return None

    await E2eeDistributionBroadcaster(registry, allow).publish(
        origin, conversation, {"ciphertext": "skdm"}
    )
    assert linked.queue.qsize() == 1
    assert peer.queue.qsize() == 1
    assert origin.queue.qsize() == 0
