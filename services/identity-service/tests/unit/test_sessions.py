from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.core.errors import DomainError
from app.models.models import DeviceStatus
from app.schemas.api import DeviceInput
from app.services.session_service import SessionService


class Result:
    def __init__(self, value):
        self.value = value

    def scalar_one_or_none(self):
        return self.value


class Db:
    async def execute(self, _):
        return Result(SimpleNamespace(status=DeviceStatus.REVOKED))


@pytest.mark.asyncio
async def test_new_installation_registers_a_distinct_device():
    payload = DeviceInput(
        installation_id="installation-5678xxxx", platform="WEB", device_name="Browser B"
    )

    class CreatingDb:
        def __init__(self):
            self.added = []

        async def execute(self, _):
            return Result(None)

        def add(self, obj):
            obj.id = uuid4()
            self.added.append(obj)

        async def flush(self):
            return None

    db = CreatingDb()
    identity = uuid4()
    device = await SessionService().device(db, identity, payload)
    assert device.identity_id == identity
    assert device.installation_id == payload.installation_id
    assert device.id == db.added[0].id


@pytest.mark.asyncio
async def test_same_installation_reuses_device_without_replacing_id():
    existing_id = uuid4()
    existing = SimpleNamespace(
        id=existing_id,
        status=DeviceStatus.ACTIVE,
        platform="WEB",
        device_name="Browser A",
        device_model=None,
        os_version=None,
        app_version=None,
        last_seen_at=None,
    )

    class ReuseDb:
        async def execute(self, _):
            return Result(existing)

    payload = DeviceInput(
        installation_id="installation-1234", platform="WEB", device_name="Browser A renamed"
    )
    device = await SessionService().device(ReuseDb(), uuid4(), payload)
    assert device is existing
    assert device.id == existing_id
    assert device.device_name == "Browser A renamed"


@pytest.mark.asyncio
async def test_revoked_device_cannot_be_reused():
    payload = DeviceInput(
        installation_id="installation-1234", platform="WEB", device_name="Browser"
    )
    with pytest.raises(DomainError, match="DEVICE_REVOKED"):
        await SessionService().device(Db(), uuid4(), payload)
