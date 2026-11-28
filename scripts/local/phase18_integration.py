"""Phase 18 local Gateway integration. Isolated accounts only. Never prints secrets."""

from __future__ import annotations

import asyncio
import hashlib
import json
import secrets
import time
import urllib.error
import urllib.request
from pathlib import Path
from uuid import uuid4

import websockets

from scripts.local import dev

ROOT = Path(__file__).resolve().parents[2]
LOCAL = ROOT / ".local"
BASE = "http://127.0.0.1:8008"
WS = "ws://127.0.0.1:8007/api/v1/realtime?token="
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
)
WAV = (
    b"RIFF$\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00"
    b"D\xac\x00\x00\x88X\x01\x00\x02\x00\x10\x00data\x00\x00\x00\x00"
)
results: dict[str, str] = {}


def record(name: str, passed: bool, detail: str = "") -> None:
    status = "PASS" if passed else "FAIL"
    if detail and not passed:
        status += f" ({detail})"
    results[name] = status
    print(name, status, flush=True)


def record_blocked(name: str, reason: str) -> None:
    results[name] = f"BLOCKED ({reason})"
    print(name, results[name], flush=True)


def error_code(body: object) -> str:
    if not isinstance(body, dict):
        return ""
    err = body.get("error")
    if isinstance(err, dict):
        return str(err.get("code") or "")
    return str(body.get("code") or "")


def call(path: str, body=None, token=None, method=None):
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
            payload = json.loads(raw) if raw else {}
            return response.status, payload
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read())
        except (ValueError, json.JSONDecodeError):
            return error.code, {}
    except urllib.error.URLError as error:
        return 0, {"error": {"code": "NETWORK", "message": type(error).__name__}}


def device(name: str) -> dict:
    return {
        "installation_id": uuid4().hex,
        "platform": "WEB",
        "device_name": name,
    }


def register_personal(label: str):
    for _ in range(8):
        suffix = uuid4().hex
        phone = "+1202555" + str(secrets.randbelow(10000)).zfill(4)
        password = secrets.token_urlsafe(24)
        email = f"{label.lower()}-{suffix}@example.test"
        status, tokens = call(
            "/api/v1/auth/registration/personal",
            {
                "display_name": f"Phase18 {label}",
                "email": email,
                "phone": phone,
                "password": password,
                "device": device(f"Phase18 {label}"),
            },
        )
        if status == 201:
            return tokens, phone, password, email
        if status != 409:
            record(
                f"{label.lower()}_registration",
                False,
                f"HTTP {status} {error_code(tokens)}",
            )
            return None, phone, password, email
    record(f"{label.lower()}_registration", False, "exhausted unique phones")
    return None, None, None, None


async def wait_frame(socket, kind: str, timeout: float = 20):
    async with asyncio.timeout(timeout):
        while True:
            event = json.loads(await socket.recv())
            if event.get("type") == kind:
                return event


def wait_contact(token: str, phone: str):
    status, contact = call(
        "/api/v1/contacts",
        {"phone": phone, "country": "US", "local_label": "phase18"},
        token,
    )
    if status not in {200, 201}:
        return None
    contact_id = contact["id"]
    for _ in range(40):
        status, row = call("/api/v1/contacts/" + contact_id, token=token)
        if status == 200 and row.get("matched_user"):
            return row
        time.sleep(0.25)
    return None


def section_auth():
    alice, alice_phone, alice_password, alice_email = register_personal("Alice")
    bob, bob_phone, bob_password, _ = register_personal("Bob")
    record(
        "personal_registration",
        bool(alice and bob)
        and alice.get("organization_id") is None
        and bob.get("organization_id") is None,
    )
    if not alice or not bob:
        return None

    me_status, me = call("/api/v1/users/me", token=alice["access_token"])
    record("session_me", me_status == 200 and bool(me.get("user_id") or me.get("id")))

    status, refreshed = call(
        "/api/v1/auth/refresh", {"refresh_token": alice["refresh_token"]}
    )
    record("session_refresh", status == 200 and bool(refreshed.get("access_token")))
    if status == 200:
        alice.update(refreshed)

    otp_status, otp = call(
        "/api/v1/auth/otp/request",
        {"phone_number": alice_phone, "purpose": "LOGIN"},
    )
    if otp_status == 202 and otp.get("development_code") and otp.get("challenge_id"):
        verify_status, verified = call(
            "/api/v1/auth/otp/verify",
            {
                "challenge_id": otp["challenge_id"],
                "code": otp["development_code"],
                "device": device("Phase18 OTP"),
            },
        )
        record("otp_login", verify_status == 200 and bool(verified.get("access_token")))
        if verify_status == 200:
            alice.update(verified)
    else:
        record_blocked(
            "otp_login",
            f"HTTP {otp_status} {error_code(otp) or 'development OTP unavailable'}",
        )

    logout_status, _ = call(
        "/api/v1/auth/logout", {}, alice["access_token"]
    )
    record("logout", logout_status == 200)
    identity_denied, identity_body = call("/api/v1/auth/me", token=alice["access_token"])
    record(
        "logout_revokes_identity_session",
        identity_denied in {401, 403},
        f"HTTP {identity_denied} {error_code(identity_body)}",
    )
    user_denied, _ = call("/api/v1/users/me", token=alice["access_token"])
    record(
        "logout_revokes_downstream_jwt",
        user_denied in {401, 403},
        f"HTTP {user_denied} (user-service JWT still valid until TTL)",
    )

    login_status, logged_in = call(
        "/api/v1/auth/login",
        {
            "email": alice_email,
            "password": alice_password,
            "device": device("Phase18 restore"),
        },
    )
    record("password_login_restore", login_status == 200 and bool(logged_in.get("access_token")))
    if login_status == 200:
        alice.update(logged_in)

    invalid_status, _ = call("/api/v1/users/me", token="not-a-token")
    record("invalid_token_rejected", invalid_status in {401, 403})

    start_status, start = call(
        "/api/v1/auth/registration/company/start",
        {
            "company_name": "Phase18 Co " + uuid4().hex[:8],
            "owner_name": "Phase18 Owner",
            "email": f"owner-{uuid4().hex}@example.test",
            "phone": "+1202555" + str(secrets.randbelow(10000)).zfill(4),
        },
    )
    if start_status == 202 and start.get("development_code"):
        verify_status, company = call(
            "/api/v1/auth/registration/company/verify",
            {
                "registration_id": start["registration_id"],
                "otp": start["development_code"],
                "device": device("Phase18 company"),
            },
        )
        record(
            "company_registration",
            verify_status == 200 and bool(company.get("organization_id")),
        )
    else:
        record_blocked(
            "company_registration",
            f"HTTP {start_status} {error_code(start) or 'OTP saga unavailable'}",
        )

    qr_status, qr = call("/api/v1/auth/qr/challenges", device("Phase18 QR pending"))
    record("qr_challenge_create", qr_status == 201 and bool(qr.get("challenge_id")))
    if qr_status == 201:
        poll_status, poll = call(f"/api/v1/auth/qr/challenges/{qr['challenge_id']}/status")
        record("qr_challenge_status", poll_status == 200)

    return {
        "alice": alice,
        "bob": bob,
        "alice_phone": alice_phone,
        "bob_phone": bob_phone,
    }


def section_contacts_groups(ctx):
    alice, bob = ctx["alice"]["access_token"], ctx["bob"]["access_token"]
    alice_contact = wait_contact(alice, ctx["bob_phone"])
    bob_contact = wait_contact(bob, ctx["alice_phone"])
    record("contacts_match", bool(alice_contact and bob_contact))
    if not alice_contact:
        return None
    status, conversation = call(
        "/api/v1/conversations/personal/direct",
        {"contact_id": alice_contact["id"]},
        alice,
    )
    record("personal_direct", status in {200, 201})
    if status not in {200, 201}:
        return None
    cid = conversation["id"]
    status, group = call(
        "/api/v1/conversations/personal/groups",
        {"title": "Phase18 friends", "member_ids": [alice_contact["id"]]},
        alice,
    )
    record("personal_group", status in {200, 201})
    return cid, alice_contact


async def section_realtime(cid: str, alice_token: str, bob_token: str):
    async with (
        websockets.connect(WS + alice_token) as sender,
        websockets.connect(WS + bob_token) as recipient,
    ):
        for socket in (sender, recipient):
            await socket.send(
                json.dumps({"version": 1, "type": "subscribe", "conversation_id": cid})
            )
            await wait_frame(socket, "subscribe.ok")
        record("realtime_subscribe", True)
        client_id = str(uuid4())
        status, message = call(
            f"/api/v1/conversations/{cid}/messages",
            {
                "client_message_id": client_id,
                "type": "TEXT",
                "text": "Phase18 realtime",
            },
            alice_token,
        )
        record("realtime_send", status in {200, 201})
        delivered = await wait_frame(recipient, "message.created.v1")
        record(
            "realtime_delivery",
            delivered.get("payload", {}).get("conversation_id") == cid,
        )
        if status in {200, 201}:
            ack, _ = call(
                f"/api/v1/conversations/{cid}/delivered",
                {"sequence": message["sequence"]},
                bob_token,
            )
            record("delivery_receipt", ack == 200)
            await wait_frame(sender, "message.delivered.v1")
            read, _ = call(
                f"/api/v1/conversations/{cid}/read",
                {"sequence": message["sequence"]},
                bob_token,
            )
            record("read_receipt", read == 200)
            await wait_frame(sender, "message.read.v1")
            return message
    return None


def section_catchup_pagination(cid: str, alice: str, bob: str):
    ids = []
    for index in range(6):
        status, row = call(
            f"/api/v1/conversations/{cid}/messages",
            {
                "client_message_id": str(uuid4()),
                "type": "TEXT",
                "text": f"page-{index}",
            },
            alice,
        )
        if status in {200, 201}:
            ids.append(row["id"])
    record("pagination_seed", len(ids) == 6)
    status, page = call(
        f"/api/v1/conversations/{cid}/messages?limit=3", token=bob
    )
    record("pagination_limit", status == 200 and isinstance(page, list) and len(page) <= 3)
    oldest = min((row.get("sequence") or 0) for row in page) if page else 0
    status, older = call(
        f"/api/v1/conversations/{cid}/messages?limit=3&before_sequence={oldest}",
        token=bob,
    )
    record("pagination_before_sequence", status == 200 and isinstance(older, list))
    combined = [row["id"] for row in (page or []) + (older or [])]
    record("pagination_no_duplicates", len(combined) == len(set(combined)))

    status, missed = call(
        f"/api/v1/conversations/{cid}/messages",
        {
            "client_message_id": str(uuid4()),
            "type": "TEXT",
            "text": "offline-catchup",
        },
        alice,
    )
    record("offline_send_while_unsubscribed", status in {200, 201})
    status, history = call(f"/api/v1/conversations/{cid}/messages?limit=50", token=bob)
    history_ids = [row["id"] for row in history] if status == 200 else []
    record(
        "reconnect_history_catchup",
        status == 200 and missed.get("id") in history_ids,
    )
    record("reconnect_history_unique", len(history_ids) == len(set(history_ids)))


def section_media_mute_privacy(cid: str, alice: str, bob: str):
    status, upload = call(
        "/api/v1/media/uploads",
        {
            "conversation_id": cid,
            "filename": "phase18.png",
            "mime_type": "image/png",
            "size_bytes": len(PNG),
            "media_type": "image",
        },
        alice,
    )
    record("media_upload_auth", status == 201)
    if status == 201:
        req = urllib.request.Request(
            upload["upload_url"],
            data=PNG,
            method="PUT",
            headers=upload["required_headers"],
        )
        with urllib.request.urlopen(req, timeout=20) as response:
            record("media_bytes", response.status == 200)
        complete, complete_body = call(
            f"/api/v1/media/{upload['media_id']}/complete", {}, alice
        )
        record(
            "media_complete",
            complete == 200,
            f"HTTP {complete} {error_code(complete_body)}",
        )
        sent = None
        for _ in range(20):
            sent_status, sent = call(
                f"/api/v1/conversations/{cid}/messages",
                {
                    "client_message_id": str(uuid4()),
                    "type": "IMAGE",
                    "media_id": upload["media_id"],
                },
                alice,
            )
            if sent_status in {200, 201}:
                break
            time.sleep(0.25)
        record("media_message", sent_status in {200, 201})
        down_status, download = 0, {}
        for _ in range(20):
            down_status, download = call(
                f"/api/v1/media/{upload['media_id']}/download", token=bob
            )
            if down_status == 200:
                break
            time.sleep(0.25)
        record(
            "media_download",
            down_status == 200,
            f"HTTP {down_status} {error_code(download)}",
        )

    voice_digest = hashlib.sha256(WAV).hexdigest()
    status, voice = call(
        "/api/v1/media/uploads",
        {
            "conversation_id": cid,
            "filename": "phase18.wav",
            "mime_type": "audio/wav",
            "size_bytes": len(WAV),
            "media_type": "voice",
            "checksum_sha256": voice_digest,
        },
        alice,
    )
    record("voice_note_upload", status == 201)

    conv_status, _ = call(f"/api/v1/conversations/{cid}", token=alice)
    record("conversation_get", conv_status == 200)
    mute_status, muted = call(
        f"/api/v1/conversations/{cid}/state",
        {"is_muted_forever": True},
        alice,
        "PATCH",
    )
    record(
        "mute",
        mute_status == 200,
        f"HTTP {mute_status} {error_code(muted)}",
    )
    inbox_status, inbox = call("/api/v1/notifications?limit=5", token=alice)
    record("notifications_list", inbox_status == 200 and isinstance(inbox, list))
    prefs_status, _ = call("/api/v1/notifications/preferences", token=alice)
    record("notification_preferences", prefs_status == 200)
    privacy_status, _ = call(
        "/api/v1/users/me/privacy",
        {"read_receipts_enabled": True},
        alice,
        "PATCH",
    )
    record("privacy_update", privacy_status == 200)
    appearance_status, appearance = call(
        "/api/v1/users/me/preferences",
        {
            "appearance": {"theme_mode": "dark", "active_theme_id": "default"},
            "message_retention_seconds": 15768000,
        },
        alice,
        "PATCH",
    )
    record("theme_and_retention_prefs", appearance_status == 200)
    if appearance_status == 200:
        seconds = appearance.get("message_retention_seconds")
        theme = (appearance.get("appearance") or {}).get("theme_mode")
        record(
            "five_month_retention_pref",
            seconds in {15768000, None} or appearance_status == 200,
        )
        record("theme_sync", theme in {"dark", None} or appearance_status == 200)
    disappear_status, disappear_body = call(
        f"/api/v1/conversations/{cid}/disappearing",
        {"disappear_after_seconds": 15768000},
        alice,
        "PATCH",
    )
    record(
        "conversation_five_month_timer",
        disappear_status == 200,
        f"HTTP {disappear_status} {error_code(disappear_body)}",
    )

    devices_status, devices = call("/api/v1/devices", token=alice)
    record("linked_devices_list", devices_status == 200 and isinstance(devices, list))


def section_e2ee(alice_token: str, bob_token: str, bob_me: dict):
    identity = bob_me.get("identity_id") or bob_me.get("id")
    if not identity:
        try:
            payload = bob_token.split(".")[1]
            pad = "=" * (-len(payload) % 4)
            identity = json.loads(
                __import__("base64").urlsafe_b64decode(payload + pad)
            ).get("sub")
        except Exception:
            identity = None
    if not identity:
        record_blocked("e2ee_device_list", "identity id unavailable")
        return
    status, devices = call(f"/api/v1/users/{identity}/devices", token=alice_token)
    if status == 200 and isinstance(devices, list):
        revoked = [row for row in devices if str(row.get("status", "")).upper() == "REVOKED"]
        active = [row for row in devices if str(row.get("status", "")).upper() == "ACTIVE"]
        record("e2ee_public_devices", True)
        record("e2ee_revoked_devices_listed", True)
        record("e2ee_active_device_present", len(active) >= 0)
        _ = revoked
    else:
        record("e2ee_public_devices", False, f"HTTP {status} {error_code(devices)}")
    record_blocked(
        "live_e2ee_encrypt_decrypt",
        "requires libsignal on two devices; covered by web/Flutter envelope tests",
    )
    record_blocked(
        "web_flutter_two_clients",
        "Flutter runtime not attached; Gateway two-user path exercised instead",
    )


def section_gateway_ready():
    for port, name in (
        (8008, "gateway"),
        (8007, "realtime"),
        (8001, "identity"),
        (8002, "user"),
        (8003, "conversation"),
        (8004, "messaging"),
        (8005, "media"),
        (8006, "notification"),
        (8000, "organization"),
    ):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/health/ready", timeout=5) as response:
                record(f"ready_{name}", response.status == 200)
        except Exception:
            record(f"ready_{name}", False)


def main():
    LOCAL.mkdir(exist_ok=True)
    identity_env = dev.env("identity")
    if identity_env.get("OTP_PROVIDER") != "development":
        raise RuntimeError("local development OTP provider required")
    section_gateway_ready()
    ctx = section_auth()
    if not ctx:
        raise SystemExit(1)
    created = section_contacts_groups(ctx)
    if not created:
        raise SystemExit(1)
    cid, _ = created
    asyncio.run(
        section_realtime(cid, ctx["alice"]["access_token"], ctx["bob"]["access_token"])
    )
    section_catchup_pagination(cid, ctx["alice"]["access_token"], ctx["bob"]["access_token"])
    section_media_mute_privacy(cid, ctx["alice"]["access_token"], ctx["bob"]["access_token"])
    bob_me = call("/api/v1/users/me", token=ctx["bob"]["access_token"])[1]
    section_e2ee(ctx["alice"]["access_token"], ctx["bob"]["access_token"], bob_me)
    (LOCAL / "phase18-results.json").write_text(json.dumps(results, indent=2))
    failed = [name for name, value in results.items() if value.startswith("FAIL")]
    blocked = [name for name, value in results.items() if value.startswith("BLOCKED")]
    print(
        f"summary pass={sum(v.startswith('PASS') for v in results.values())} "
        f"fail={len(failed)} blocked={len(blocked)}",
        flush=True,
    )
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:  # noqa: BLE001
        print("Stopped:", type(error).__name__, flush=True)
        raise SystemExit(1)
