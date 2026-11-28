"""Linked-device lifecycle: independent devices, JWT did, keys, QR approval, revoke."""

import base64
from unittest.mock import AsyncMock

import pytest

from app.security.tokens import decode_access_token

from .test_email_password import harness as harness
from .test_personal_accounts import personal_body


def _keys(material: bytes):
    return {
        "registration_id": 7,
        "identity_key": base64.b64encode(material).decode("ascii"),
        "signed_pre_key": {
            "key_id": 1,
            "public_key": base64.b64encode(b"\x05" + b"\x11" * 32).decode("ascii"),
            "signature": base64.b64encode(b"\x22" * 64).decode("ascii"),
        },
        "kyber_pre_key": {
            "key_id": 1,
            "public_key": base64.b64encode(b"\x33" * 100).decode("ascii"),
            "signature": base64.b64encode(b"\x22" * 64).decode("ascii"),
        },
        "one_time_pre_keys": [
            {
                "pre_key_id": 1,
                "public_key": base64.b64encode(b"\x05" + b"\x44" * 32).decode("ascii"),
            }
        ],
    }


@pytest.mark.asyncio
async def test_second_browser_gets_own_device_without_overwriting_original(
    harness, monkeypatch
):
    client, _, _ = harness
    monkeypatch.setattr(
        "app.integrations.organization_service.OrganizationServiceClient.memberships",
        AsyncMock(side_effect=AssertionError("personal")),
    )
    data = personal_body()
    first = await client.post("/api/v1/auth/registration/personal", json=data)
    assert first.status_code == 201, first.text
    device_a = first.json()["device_id"]
    token_a = first.json()["access_token"]
    assert decode_access_token(token_a)["did"] == device_a
    headers_a = {"Authorization": "Bearer " + token_a}
    keys_a = _keys(b"\x05" + b"\x01" * 32)
    assert (
        await client.put(f"/api/v1/devices/{device_a}/keys", headers=headers_a, json=keys_a)
    ).status_code == 204

    from uuid import uuid4

    second_device = {**data["device"], "installation_id": uuid4().hex}
    login_b = await client.post(
        "/api/v1/auth/login",
        json={"email": data["email"], "password": data["password"], "device": second_device},
    )
    assert login_b.status_code == 200, login_b.text
    device_b = login_b.json()["device_id"]
    token_b = login_b.json()["access_token"]
    assert device_b != device_a
    assert decode_access_token(token_b)["did"] == device_b
    assert decode_access_token(token_b)["sub"] == decode_access_token(token_a)["sub"]
    headers_b = {"Authorization": "Bearer " + token_b}
    keys_b = _keys(b"\x05" + b"\x09" * 32)
    assert (
        await client.put(f"/api/v1/devices/{device_b}/keys", headers=headers_b, json=keys_b)
    ).status_code == 204
    mismatch = await client.put(
        f"/api/v1/devices/{device_a}/keys", headers=headers_a, json=keys_b
    )
    assert mismatch.status_code == 409
    assert mismatch.json()["error"]["code"] == "IDENTITY_KEY_MISMATCH"

    identity = decode_access_token(token_a)["sub"]
    listed = await client.get(f"/api/v1/users/{identity}/devices", headers=headers_a)
    assert listed.status_code == 200
    ids = {row["device_id"] for row in listed.json()}
    assert ids == {device_a, device_b}
    assert all(row["keys_published"] for row in listed.json())

    same_install = await client.post(
        "/api/v1/auth/login",
        json={"email": data["email"], "password": data["password"], "device": data["device"]},
    )
    assert same_install.status_code == 200
    assert same_install.json()["device_id"] == device_a

    challenge = await client.post(
        "/api/v1/auth/qr/challenges",
        json={**second_device, "installation_id": uuid4().hex},
    )
    assert challenge.status_code == 201
    proof = {"secret": challenge.json()["payload"].rsplit(".", 1)[1]}
    path = "/api/v1/auth/qr/challenges/" + challenge.json()["challenge_id"]
    skipped = await client.post(path + "/consume", json=proof)
    assert skipped.status_code == 409
    assert skipped.json()["error"]["code"] == "QR_CHALLENGE_NOT_AUTHORIZED"
    assert (
        await client.post(path + "/authorize", headers=headers_a, json=proof)
    ).status_code == 200
    linked = await client.post(path + "/consume", json=proof)
    assert linked.status_code == 200
    device_c = linked.json()["device_id"]
    assert device_c not in {device_a, device_b}

    revoked = await client.post(f"/api/v1/devices/{device_b}/revoke", headers=headers_a)
    assert revoked.status_code == 200
    after = await client.get(f"/api/v1/users/{identity}/devices", headers=headers_a)
    published = {row["device_id"] for row in after.json() if row["status"] == "ACTIVE"}
    assert device_b not in published
    assert device_a in published
    denied = await client.get("/api/v1/auth/me", headers=headers_b)
    assert denied.status_code == 401
    assert denied.json()["error"]["code"] in {"SESSION_REVOKED", "DEVICE_REVOKED"}
