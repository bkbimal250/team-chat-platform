from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

from app.expiry import redact_expired_message


def test_redact_expired_message_wipes_ciphertext():
    now = datetime.now(UTC)
    message = SimpleNamespace(
        status="ACTIVE",
        expires_at=now - timedelta(seconds=1),
        deleted_at=None,
        text="secret",
        e2ee_envelope={"ciphertext": "aabb"},
        attachment={"media_id": "x"},
    )
    assert redact_expired_message(message, now) is True
    assert message.status == "DELETED"
    assert message.text is None
    assert message.e2ee_envelope is None
    assert message.attachment is None


def test_redact_skips_active_unexpired_messages():
    now = datetime.now(UTC)
    message = SimpleNamespace(
        status="ACTIVE",
        expires_at=now + timedelta(hours=1),
        deleted_at=None,
        text="ok",
        e2ee_envelope={"ciphertext": "aabb"},
        attachment=None,
    )
    assert redact_expired_message(message, now) is False
    assert message.text == "ok"
    assert message.e2ee_envelope == {"ciphertext": "aabb"}
