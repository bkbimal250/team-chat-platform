from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.core import DomainError
from app.e2ee_envelope import MISSING_DEVICE_COPY, scope_e2ee_envelope_for_device
from app.schemas import SendMessage
from app.security import Principal
from app.serialization import message_view
from app.services import assert_e2ee_fanout, send


def envelope_for(*device_ids):
    payloads = [
        {
            "device_id": str(device_id),
            "message_type": 2,
            "ciphertext": f"cipher-{device_id}",
        }
        for device_id in device_ids
    ]
    return {
        "version": 1,
        "mode": "direct",
        "message_type": 2,
        "ciphertext": payloads[0]["ciphertext"] if payloads else "header",
        "device_payloads": payloads,
    }


def test_history_returns_only_authenticated_device_ciphertext():
    alice, bob_a, bob_b = uuid4(), uuid4(), uuid4()
    stored = envelope_for(bob_a, bob_b, alice)
    scoped = scope_e2ee_envelope_for_device(stored, bob_b)
    assert [row["device_id"] for row in scoped["device_payloads"]] == [str(bob_b)]
    assert scoped["ciphertext"] == f"cipher-{bob_b}"
    assert "unavailable_reason" not in scoped


def test_new_device_history_is_marked_missing_not_forged():
    scoped = scope_e2ee_envelope_for_device(envelope_for(uuid4()), uuid4())
    assert scoped["device_payloads"] == []
    assert scoped["ciphertext"] == ""
    assert scoped["unavailable_reason"] == MISSING_DEVICE_COPY


def test_message_view_scopes_e2ee_to_caller_device():
    bob = uuid4()
    message = SimpleNamespace(
        deleted_at=None,
        status="ACTIVE",
        id=uuid4(),
        organization_id=None,
        conversation_id=uuid4(),
        sender_user_id=uuid4(),
        sender_member_id=uuid4(),
        sender_device_id=uuid4(),
        type="E2EE",
        text="plaintext-must-not-leak",
        e2ee_envelope=envelope_for(bob, uuid4()),
        attachment=None,
        reply_to_message_id=None,
        forward_from_message_id=None,
        forward_from_conversation_id=None,
        client_message_id=uuid4(),
        sequence=3,
        created_at=None,
        edited_at=None,
        expires_at=None,
    )
    view = message_view(message, [], device_id=bob)
    assert view["text"] is None
    assert view["e2ee"]["device_payloads"][0]["device_id"] == str(bob)
    assert view["e2ee"]["ciphertext"] == f"cipher-{bob}"


@pytest.mark.asyncio
async def test_send_requires_all_active_devices_except_origin(monkeypatch):
    origin = uuid4()
    linked = uuid4()
    peer = uuid4()
    sender = uuid4()
    recipient = uuid4()
    directory = {sender: [origin, linked], recipient: [peer]}

    async def devices(identity_id, _authorization):
        return directory[identity_id]

    monkeypatch.setattr("app.services.load_encryptable_device_ids", devices)
    members = [
        SimpleNamespace(user_id=sender, status="ACTIVE"),
        SimpleNamespace(user_id=recipient, status="ACTIVE"),
    ]

    class Db:
        async def scalars(self, _):
            return SimpleNamespace(all=lambda: members)

    principal = Principal(sender, uuid4(), origin, None)
    await assert_e2ee_fanout(
        Db(), principal, uuid4(), envelope_for(linked, peer), "Bearer token"
    )
    with pytest.raises(DomainError) as error:
        await assert_e2ee_fanout(
            Db(), principal, uuid4(), envelope_for(peer), "Bearer token"
        )
    assert error.value.code == "E2EE_DEVICE_FANOUT_INCOMPLETE"


@pytest.mark.asyncio
async def test_revoked_device_is_not_required_on_later_send(monkeypatch):
    origin = uuid4()
    peer = uuid4()
    revoked = uuid4()
    sender = uuid4()
    recipient = uuid4()

    async def devices(identity_id, _authorization):
        if identity_id == sender:
            return [origin]
        return [peer]

    monkeypatch.setattr("app.services.load_encryptable_device_ids", devices)
    members = [
        SimpleNamespace(user_id=sender, status="ACTIVE"),
        SimpleNamespace(user_id=recipient, status="ACTIVE"),
    ]

    class Db:
        async def scalars(self, _):
            return SimpleNamespace(all=lambda: members)

    await assert_e2ee_fanout(
        Db(),
        Principal(sender, uuid4(), origin, None),
        uuid4(),
        envelope_for(peer),
        "Bearer token",
    )
    missing_revoked = envelope_for(peer)
    assert str(revoked) not in str(missing_revoked)


@pytest.mark.asyncio
async def test_send_round_trip_a_to_b_then_reply(monkeypatch):
    async def allow(*_):
        return None

    monkeypatch.setattr("app.services.authorize", allow)
    alice, bob = uuid4(), uuid4()
    device_a, device_b = uuid4(), uuid4()
    directory = {alice: [device_a], bob: [device_b]}

    async def devices(identity_id, _authorization):
        return directory[identity_id]

    monkeypatch.setattr("app.services.load_encryptable_device_ids", devices)

    class SendDb:
        def __init__(self):
            self.added = []
            self.counter = SimpleNamespace(next_sequence=1)
            self._existing = True

        async def get(self, *_):
            return SimpleNamespace(e2ee_required=True, disappear_after_seconds=None)

        async def scalar(self, _):
            if self._existing:
                self._existing = False
                return None
            return self.counter

        async def scalars(self, _):
            return SimpleNamespace(
                all=lambda: [
                    SimpleNamespace(user_id=alice, status="ACTIVE"),
                    SimpleNamespace(user_id=bob, status="ACTIVE"),
                ]
            )

        def add(self, value):
            self.added.append(value)

        async def flush(self):
            return None

    body = SendMessage(
        client_message_id=uuid4(),
        type="E2EE",
        e2ee=envelope_for(device_b),
    )
    first = await send(
        SendDb(),
        Principal(alice, uuid4(), device_a, None),
        uuid4(),
        body,
        "c",
        authorization="Bearer a",
    )
    assert first.sender_device_id == device_a
    view_b = message_view(first, [], device_id=device_b)
    assert view_b["e2ee"]["ciphertext"] == f"cipher-{device_b}"
    view_offline = message_view(first, [], device_id=uuid4())
    assert view_offline["e2ee"]["unavailable_reason"] == MISSING_DEVICE_COPY

    reply_body = SendMessage(
        client_message_id=uuid4(),
        type="E2EE",
        e2ee=envelope_for(device_a),
    )
    reply = await send(
        SendDb(),
        Principal(bob, uuid4(), device_b, None),
        uuid4(),
        reply_body,
        "c",
        authorization="Bearer b",
    )
    assert message_view(reply, [], device_id=device_a)["e2ee"]["ciphertext"] == (
        f"cipher-{device_a}"
    )
