import base64
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.core.errors import DomainError
from app.models.models import DeviceStatus
from app.schemas.e2ee import DeviceKeysUpload, OneTimePreKeyUpload
from app.services.e2ee_service import E2eeService


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def _upload(*, identity: bytes) -> DeviceKeysUpload:
    return DeviceKeysUpload(
        registration_id=7,
        identity_key=_b64(identity),
        signed_pre_key={
            "key_id": 1,
            "public_key": _b64(b"\x05" + b"\x11" * 32),
            "signature": _b64(b"\x22" * 64),
        },
        kyber_pre_key={
            "key_id": 1,
            "public_key": _b64(b"\x33" * 100),
            "signature": _b64(b"\x22" * 64),
        },
        one_time_pre_keys=[],
    )


class FakeDb:
    def __init__(self, device, bundle=None):
        self.device = device
        self.bundle = bundle
        self.added = []

    async def get(self, _model, _id):
        return self.bundle

    def add(self, obj):
        self.added.append(obj)
        self.bundle = obj

    async def flush(self):
        return None

    async def scalar(self, _):
        return None


class DeviceLookupDb:
    def __init__(self, device, bundle=None):
        self.device = device
        self.bundle = bundle

    async def scalar(self, _):
        return self.device

    async def get(self, _model, _id):
        return self.bundle


@pytest.mark.asyncio
async def test_prekey_bundle_missing_published_keys():
    device = SimpleNamespace(
        status=DeviceStatus.ACTIVE, id=uuid4(), identity_id=uuid4()
    )

    with pytest.raises(DomainError, match="E2EE_NOT_CONFIGURED"):
        await E2eeService().fetch_prekey_bundle(
            DeviceLookupDb(device), device.identity_id, device.id
        )


@pytest.mark.asyncio
async def test_first_login_publishes_identity_keys():
    device = SimpleNamespace(
        status=DeviceStatus.ACTIVE, id=uuid4(), identity_id=uuid4()
    )
    db = FakeDb(device)
    identity = b"\x05" + b"\x01" * 32
    row = await E2eeService().upsert_device_keys(db, device, _upload(identity=identity))
    assert row.identity_key_public == identity
    assert row.key_version == 1
    assert db.bundle is row


@pytest.mark.asyncio
async def test_returning_login_updates_prekeys_without_replacing_identity():
    device = SimpleNamespace(
        status=DeviceStatus.ACTIVE, id=uuid4(), identity_id=uuid4()
    )
    identity = b"\x05" + b"\x01" * 32
    existing = SimpleNamespace(
        identity_key_public=identity,
        registration_id=1,
        key_version=1,
        signed_prekey_id=1,
        signed_prekey_public=b"",
        signed_prekey_signature=b"",
        kyber_prekey_id=1,
        kyber_prekey_public=b"",
        kyber_prekey_signature=b"",
        rotated_at=None,
    )
    db = FakeDb(device, existing)
    row = await E2eeService().upsert_device_keys(db, device, _upload(identity=identity))
    assert row is existing
    assert row.identity_key_public == identity
    assert row.key_version == 1
    assert row.registration_id == 7


@pytest.mark.asyncio
async def test_upsert_rejects_silent_identity_replacement():
    device = SimpleNamespace(
        status=DeviceStatus.ACTIVE, id=uuid4(), identity_id=uuid4()
    )
    existing = SimpleNamespace(identity_key_public=b"\x05" + b"\x01" * 32)
    db = FakeDb(device, existing)
    with pytest.raises(DomainError, match="IDENTITY_KEY_MISMATCH"):
        await E2eeService().upsert_device_keys(
            db, device, _upload(identity=b"\x05" + b"\x09" * 32)
        )


@pytest.mark.asyncio
async def test_revoked_device_cannot_publish_or_fetch():
    device = SimpleNamespace(
        status=DeviceStatus.REVOKED, id=uuid4(), identity_id=uuid4()
    )
    with pytest.raises(DomainError, match="DEVICE_REVOKED"):
        await E2eeService().upsert_device_keys(
            FakeDb(device), device, _upload(identity=b"\x05" + b"\x01" * 32)
        )
    with pytest.raises(DomainError, match="DEVICE_NOT_FOUND"):
        await E2eeService().fetch_prekey_bundle(
            DeviceLookupDb(device), device.identity_id, device.id
        )


@pytest.mark.asyncio
async def test_republishing_a_consumed_prekey_is_idempotent():
    device_id = uuid4()
    key = b"\x05" + b"\x44" * 32
    consumed = SimpleNamespace(public_key=key, consumed_at=object())

    class Db:
        calls = 0

        async def scalar(self, _statement):
            self.calls += 1
            return None if self.calls == 1 else consumed

    db = Db()
    await E2eeService()._store_prekeys(
        db, device_id, [OneTimePreKeyUpload(pre_key_id=100, public_key=_b64(key))]
    )
    assert db.calls == 2


@pytest.mark.asyncio
async def test_reused_prekey_id_cannot_replace_public_key():
    device_id = uuid4()
    existing = SimpleNamespace(public_key=b"\x05" + b"\x44" * 32, consumed_at=None)

    class Db:
        calls = 0

        async def scalar(self, _statement):
            self.calls += 1
            return None if self.calls == 1 else existing

    with pytest.raises(DomainError, match="PREKEY_ID_REUSE"):
        await E2eeService()._store_prekeys(
            Db(),
            device_id,
            [OneTimePreKeyUpload(pre_key_id=100, public_key=_b64(b"\x05" + b"\x55" * 32))],
        )


@pytest.mark.asyncio
async def test_new_prekey_is_inserted_once():
    class Db:
        calls = 0

        async def scalar(self, _statement):
            self.calls += 1
            return uuid4()

    db = Db()
    await E2eeService()._store_prekeys(
        db,
        uuid4(),
        [OneTimePreKeyUpload(pre_key_id=100, public_key=_b64(b"\x05" + b"\x44" * 32))],
    )
    assert db.calls == 1


@pytest.mark.asyncio
async def test_duplicate_prekey_ids_in_same_payload_are_idempotent():
    key = b"\x05" + b"\x44" * 32

    class Db:
        calls = 0

        async def scalar(self, _statement):
            self.calls += 1
            return uuid4()

    db = Db()
    item = OneTimePreKeyUpload(pre_key_id=100, public_key=_b64(key))
    await E2eeService()._store_prekeys(db, uuid4(), [item, item])
    assert db.calls == 1


@pytest.mark.asyncio
async def test_encryptable_devices_exclude_unpublished_and_revoked():
    identity = uuid4()
    keyed = SimpleNamespace(
        id=uuid4(),
        identity_id=identity,
        platform="WEB",
        device_name="A",
        status=DeviceStatus.ACTIVE,
        last_seen_at=None,
    )
    bare = SimpleNamespace(
        id=uuid4(),
        identity_id=identity,
        platform="WEB",
        device_name="B",
        status=DeviceStatus.ACTIVE,
        last_seen_at=None,
    )
    bundle = SimpleNamespace(
        registration_id=1,
        key_version=1,
        identity_key_public=b"\x05" + b"\x01" * 32,
        rotated_at=None,
    )

    class ListDb:
        async def execute(self, _):
            return SimpleNamespace(all=lambda: [(keyed, bundle), (bare, None)])

    ids = await E2eeService().encryptable_device_ids(ListDb(), identity)
    assert ids == [keyed.id]


@pytest.mark.asyncio
async def test_duplicate_prekey_ids_in_same_payload_cannot_diverge():
    class Db:
        calls = 0

        async def scalar(self, _statement):
            self.calls += 1
            if self.calls > 1:
                raise AssertionError("diverging duplicate must not touch the database again")
            return uuid4()

    db = Db()
    with pytest.raises(DomainError, match="PREKEY_ID_REUSE"):
        await E2eeService()._store_prekeys(
            db,
            uuid4(),
            [
                OneTimePreKeyUpload(
                    pre_key_id=100, public_key=_b64(b"\x05" + b"\x44" * 32)
                ),
                OneTimePreKeyUpload(
                    pre_key_id=100, public_key=_b64(b"\x05" + b"\x55" * 32)
                ),
            ],
        )
    assert db.calls == 1
