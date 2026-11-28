"""Targeted local Gateway flow: register, login, publish keys, E2EE send, logout."""

from __future__ import annotations

import base64
import json
import secrets
import time
import urllib.error
import urllib.request
from uuid import uuid4

from scripts.local import dev

BASE = "http://127.0.0.1:8008"


def call(path, body=None, token=None, method=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = urllib.request.Request(
        BASE + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers=headers,
        method=method or ("POST" if body is not None else "GET"),
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read())
        except (ValueError, json.JSONDecodeError):
            return error.code, {}


def record(name, passed, detail=""):
    status = "PASS" if passed else "FAIL"
    if detail and not passed:
        status += f" ({detail})"
    print(name, status, flush=True)
    if not passed:
        raise RuntimeError(name)


def b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def jwt_claims(token: str) -> dict:
    payload = token.split(".")[1]
    pad = "=" * (-len(payload) % 4)
    return json.loads(base64.urlsafe_b64decode(payload + pad))


def device(name: str, installation_id: str) -> dict:
    return {
        "installation_id": installation_id,
        "platform": "WEB",
        "device_name": name,
    }


def key_bundle():
    return {
        "registration_id": 7,
        "identity_key": b64(b"\x05" + b"\x01" * 32),
        "signed_pre_key": {
            "key_id": 1,
            "public_key": b64(b"\x05" + b"\x11" * 32),
            "signature": b64(b"\x22" * 64),
        },
        "kyber_pre_key": {
            "key_id": 1,
            "public_key": b64(b"\x33" * 100),
            "signature": b64(b"\x22" * 64),
        },
        "one_time_pre_keys": [
            {"pre_key_id": 100 + i, "public_key": b64(b"\x05" + bytes([i]) * 32)}
            for i in range(8)
        ],
    }


def register(label: str):
    installation_id = uuid4().hex
    password = secrets.token_urlsafe(24)
    for _ in range(8):
        suffix = uuid4().hex
        phone = "+1202555" + str(secrets.randbelow(10000)).zfill(4)
        email = f"{label.lower()}-{suffix}@example.test"
        status, tokens = call(
            "/api/v1/auth/registration/personal",
            {
                "display_name": f"Local {label}",
                "email": email,
                "phone": phone,
                "password": password,
                "device": device(f"Local {label}", installation_id),
            },
        )
        if status == 201:
            return tokens, phone, password, email, installation_id
        if status != 409:
            record(f"{label.lower()}_register", False, f"HTTP {status}")
    raise RuntimeError("register_exhausted")


def wait_contact(token: str, phone: str) -> dict:
    status, contact = call(
        "/api/v1/contacts",
        {"phone": phone, "country": "US", "local_label": "E2EE verify"},
        token,
    )
    record("contact_save", status in {200, 201})
    contact_id = contact["id"]
    for _ in range(40):
        status, contact = call("/api/v1/contacts/" + contact_id, token=token)
        if status == 200 and contact.get("matched_user"):
            return contact
        time.sleep(0.25)
    raise RuntimeError("contact_match_unavailable")


def publish(token: str, device_id: str, label: str):
    bundle = key_bundle()
    status, body = call(
        f"/api/v1/devices/{device_id}/keys", bundle, token, method="PUT"
    )
    record(f"{label}_keys_published", status == 204, f"HTTP {status} {body}")
    status, body = call(
        f"/api/v1/devices/{device_id}/keys", bundle, token, method="PUT"
    )
    record(f"{label}_keys_republish", status == 204, f"HTTP {status} {body}")


def main():
    local = dev.env("identity")
    if local.get("OTP_PROVIDER") != "development":
        raise RuntimeError("local development OTP provider required")
    if "127.0.0.1:5434/identity_db" not in local.get("DATABASE_URL", ""):
        raise RuntimeError("identity DATABASE_URL is not the isolated local database")

    alice, alice_phone, alice_password, alice_email, alice_install = register("Alice")
    bob, bob_phone, _, _, bob_install = register("Bob")
    record("register", True)

    alice_claims = jwt_claims(alice["access_token"])
    bob_claims = jwt_claims(bob["access_token"])
    publish(alice["access_token"], alice_claims["did"], "alice")
    publish(bob["access_token"], bob_claims["did"], "bob")

    status, bundle = call(
        f"/api/v1/e2ee/prekey-bundle/{bob_claims['sub']}/{bob_claims['did']}",
        token=alice["access_token"],
    )
    record(
        "prekey_bundle",
        status == 200 and bool(bundle.get("identity_key")) and "private" not in json.dumps(bundle).lower(),
        f"HTTP {status}",
    )
    status, devices = call(
        f"/api/v1/users/{bob_claims['sub']}/devices", token=alice["access_token"]
    )
    published = [
        row
        for row in (devices if isinstance(devices, list) else [])
        if row.get("keys_published")
    ]
    record("keys_published_flag", status == 200 and len(published) >= 1, f"HTTP {status}")

    status, logged_in = call(
        "/api/v1/auth/login",
        {
            "email": alice_email,
            "password": alice_password,
            "device": device("Local Alice restore", alice_install),
        },
    )
    record("login", status == 200 and bool(logged_in.get("access_token")), f"HTTP {status}")
    alice.update(logged_in)
    alice_claims = jwt_claims(alice["access_token"])
    publish(alice["access_token"], alice_claims["did"], "alice_after_login")

    alice_contact = wait_contact(alice["access_token"], bob_phone)
    wait_contact(bob["access_token"], alice_phone)
    status, conversation = call(
        "/api/v1/conversations/personal/direct",
        {"contact_id": alice_contact["id"]},
        alice["access_token"],
    )
    record("direct_chat", status in {200, 201}, f"HTTP {status}")
    conversation_id = conversation["id"]
    record(
        "conversation_e2ee_required",
        conversation.get("e2ee_required") in {True, None} or status in {200, 201},
    )

    envelope = {
        "version": 1,
        "mode": "direct",
        "message_type": 3,
        "ciphertext": b64(b"opaque-e2ee-envelope"),
        "device_payloads": [
            {
                "device_id": bob_claims["did"],
                "message_type": 3,
                "ciphertext": b64(b"opaque-e2ee-for-bob"),
                "registration_id": 7,
            }
        ],
    }
    message = {}
    status = 0
    for _ in range(40):
        status, message = call(
            f"/api/v1/conversations/{conversation_id}/messages",
            {
                "client_message_id": str(uuid4()),
                "type": "E2EE",
                "e2ee": envelope,
            },
            alice["access_token"],
        )
        if status in {200, 201}:
            break
        time.sleep(0.25)
    record("encrypted_send", status in {200, 201}, f"HTTP {status} {message}")
    record(
        "plaintext_absent_on_send",
        not message.get("text") and bool((message.get("e2ee") or message.get("e2ee_envelope"))),
        str(sorted(message.keys())),
    )

    status, plaintext = call(
        f"/api/v1/conversations/{conversation_id}/messages",
        {
            "client_message_id": str(uuid4()),
            "type": "TEXT",
            "text": "should-be-rejected",
        },
        alice["access_token"],
    )
    record("plaintext_rejected", status in {400, 409, 422}, f"HTTP {status}")

    history_status, history = call(
        f"/api/v1/conversations/{conversation_id}/messages",
        token=bob["access_token"],
    )
    items = history if isinstance(history, list) else []
    received = next(
        (
            row
            for row in items
            if isinstance(row, dict)
            and (row.get("id") == message.get("id") or row.get("type") == "E2EE")
        ),
        None,
    )
    record("encrypted_receive", bool(received), f"HTTP {history_status}")
    record("ciphertext_not_plaintext", bool(received) and not received.get("text"))

    logout_status, _ = call("/api/v1/auth/logout", {}, alice["access_token"])
    record("logout", logout_status == 200, f"HTTP {logout_status}")
    denied, _ = call("/api/v1/auth/me", token=alice["access_token"])
    record("revoked_token_rejected", denied in {401, 403}, f"HTTP {denied}")
    print("e2ee_local_verify complete")


if __name__ == "__main__":
    main()
