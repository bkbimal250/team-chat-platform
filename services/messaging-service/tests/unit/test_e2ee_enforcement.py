from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.core import DomainError
from app.schemas import EditMessage, SendMessage
from app.services import require_encrypted_content, send


def test_encrypted_conversation_rejects_plaintext_and_media():
    encrypted = SimpleNamespace(e2ee_required=True)
    for kind in ("TEXT", "IMAGE", "VIDEO", "AUDIO", "VOICE", "DOCUMENT"):
        with pytest.raises(DomainError) as error:
            require_encrypted_content(encrypted, kind)
        assert error.value.code == "E2EE_REQUIRED"
    require_encrypted_content(encrypted, "E2EE")


def test_legacy_conversation_retains_plaintext_compatibility():
    legacy = SimpleNamespace(e2ee_required=False)
    require_encrypted_content(legacy, "TEXT")
    require_encrypted_content(legacy, "IMAGE")
    require_encrypted_content(legacy, "E2EE")


def test_unknown_encryption_state_fails_closed():
    with pytest.raises(DomainError) as error:
        require_encrypted_content(None, "TEXT")
    assert error.value.code == "CONVERSATION_UNAVAILABLE"


@pytest.mark.asyncio
async def test_plaintext_rejected_before_write(monkeypatch):
    async def allow(*_):
        return None

    monkeypatch.setattr("app.services.authorize", allow)

    class Db:
        writes = 0

        async def get(self, *_):
            return SimpleNamespace(e2ee_required=True)

        async def scalar(self, *_):
            raise AssertionError("plaintext should be rejected before message queries")

        def add(self, _):
            self.writes += 1

    db = Db()
    principal = SimpleNamespace(organization_id=None)
    with pytest.raises(DomainError) as error:
        await send(
            db, principal, uuid4(), SendMessage(client_message_id=uuid4(), text="secret"), "c"
        )
    assert error.value.code == "E2EE_REQUIRED"
    assert db.writes == 0


@pytest.mark.asyncio
async def test_plaintext_edit_rejected_before_write(monkeypatch):
    from app.main import edit

    async def allow(*_):
        return None

    monkeypatch.setattr("app.main.authorize", allow)
    conversation_id = uuid4()
    message_id = uuid4()
    principal = SimpleNamespace(organization_id=None)
    message = SimpleNamespace(id=message_id, conversation_id=conversation_id, type="TEXT")

    class Db:
        writes = 0

        def begin(self):
            return self

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def scalar(self, *_):
            return message

        async def get(self, *_):
            return SimpleNamespace(e2ee_required=True)

        def add(self, _):
            self.writes += 1

    db = Db()
    with pytest.raises(DomainError) as error:
        await edit(
            message_id,
            EditMessage(text="plaintext edit"),
            SimpleNamespace(headers={}),
            principal,
            db,
        )
    assert error.value.code == "E2EE_REQUIRED"
    assert db.writes == 0
