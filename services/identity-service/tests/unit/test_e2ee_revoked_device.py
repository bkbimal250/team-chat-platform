from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.core.errors import DomainError
from app.models.models import DeviceStatus
from app.services.e2ee_service import E2eeService


class Db:
    def __init__(self, device):
        self.device = device

    async def scalar(self, _):
        return self.device

    async def get(self, _model, _id):
        return SimpleNamespace()


@pytest.mark.asyncio
async def test_prekey_bundle_hides_revoked_devices():
    device = SimpleNamespace(status=DeviceStatus.REVOKED, id=uuid4(), identity_id=uuid4())
    with pytest.raises(DomainError, match="DEVICE_NOT_FOUND"):
        await E2eeService().fetch_prekey_bundle(Db(device), device.identity_id, device.id)


@pytest.mark.asyncio
async def test_key_upload_rejected_for_revoked_device():
    device = SimpleNamespace(status=DeviceStatus.REVOKED, id=uuid4(), identity_id=uuid4())
    with pytest.raises(DomainError, match="DEVICE_REVOKED"):
        await E2eeService().upsert_device_keys(Db(device), device, SimpleNamespace())
