import logging
from types import SimpleNamespace
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import app.auth as auth
import app.main as main
from app.auth import Principal
from app.core import ProtocolError
from app.presence import PresenceService
from app.registry import Registry
from app.runtime import Runtime
from app.session_denylist import ALLOW, REVOKED, UNAVAILABLE
from app.typing import TypingBroadcaster


@pytest.fixture
def signing_keys(monkeypatch):
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = private_key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
    public_pem = private_key.public_key().public_bytes(
        serialization.Encoding.PEM,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    monkeypatch.setattr(
        auth,
        "settings",
        lambda: SimpleNamespace(
            jwt_public_key=public_pem.decode(),
            jwt_algorithm="RS256",
            jwt_issuer="identity-service",
            jwt_audience="team-chat-platform",
        ),
    )
    return private_pem


def signed_token(private_key, *, expiry):
    return jwt.encode(
        {
            "sub": str(uuid4()),
            "sid": str(uuid4()),
            "did": str(uuid4()),
            "exp": expiry,
            "iss": "identity-service",
            "aud": "team-chat-platform",
        },
        private_key,
        algorithm="RS256",
    )


def test_realtime_authenticates_valid_and_expired_jwts(signing_keys):
    import time

    valid = signed_token(signing_keys, expiry=int(time.time()) + 300)
    assert auth.authenticate(valid).session_id

    expired = signed_token(signing_keys, expiry=int(time.time()) - 1)
    with pytest.raises(ProtocolError, match="Authentication failed") as expired_error:
        auth.authenticate(expired)
    assert expired_error.value.code == "AUTH_EXPIRED"

    mismatched_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    mismatched_token = signed_token(
        mismatched_key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        ),
        expiry=int(time.time()) + 300,
    )
    with pytest.raises(ProtocolError) as signature_error:
        auth.authenticate(mismatched_token)
    assert signature_error.value.code == "AUTH_SIGNATURE_INVALID"


def prepare_test_app(monkeypatch, *, authenticate, revocation):
    config = SimpleNamespace(
        app_env="test",
        redis_url="",
        max_frame_bytes=65536,
        max_queue_size=100,
        instance_id="test",
    )
    monkeypatch.setattr(main, "settings", lambda: config)
    registry = Registry(100, instance_id="test")
    monkeypatch.setattr(main, "registry", registry)
    monkeypatch.setattr(main, "runtime", Runtime())
    monkeypatch.setattr(main, "presence_service", PresenceService())
    monkeypatch.setattr(
        main,
        "typing_broadcaster",
        TypingBroadcaster(registry, lambda *_args: None),
    )
    monkeypatch.setattr(main, "authenticate", authenticate)
    async def check_session(*_args, **_kwargs):
        return revocation

    monkeypatch.setattr(main, "check_session", check_session)
    monkeypatch.setattr(main, "accepting_connections", True)
    return registry


def test_websocket_accepts_only_after_first_frame_auth(monkeypatch):
    principal = Principal(uuid4(), uuid4(), uuid4(), None, uuid4())
    registry = prepare_test_app(
        monkeypatch, authenticate=lambda token: principal, revocation=ALLOW
    )

    with TestClient(main.app) as client:
        with client.websocket_connect("/api/v1/realtime") as websocket:
            websocket.send_json(
                {
                    "version": 1,
                    "type": "connection.authenticate.v1",
                    "access_token": "test-token",
                }
            )
            assert websocket.receive_json()["type"] == "connection.ready.v1"
            assert len(registry.connections) == 1


@pytest.mark.parametrize(
    ("authenticate", "revocation", "close_code", "reason"),
    [
        (
            lambda _token: (_ for _ in ()).throw(ProtocolError("AUTH_INVALID", "invalid")),
            ALLOW,
            4401,
            "auth_invalid",
        ),
        (lambda _token: Principal(uuid4(), uuid4(), uuid4(), None, uuid4()), REVOKED, 4403, "session_revoked"),
        (lambda _token: Principal(uuid4(), uuid4(), uuid4(), None, uuid4()), UNAVAILABLE, 1013, "revocation_check_unavailable"),
    ],
)
def test_websocket_auth_rejections_are_distinguishable_and_do_not_register(
    monkeypatch, caplog, authenticate, revocation, close_code, reason
):
    caplog.set_level(logging.INFO)
    registry = prepare_test_app(
        monkeypatch, authenticate=authenticate, revocation=revocation
    )
    secret = "never-log-this-access-token"
    with TestClient(main.app) as client:
        with client.websocket_connect("/api/v1/realtime") as websocket:
            websocket.send_json(
                {
                    "version": 1,
                    "type": "connection.authenticate.v1",
                    "access_token": secret,
                }
            )
            with pytest.raises(WebSocketDisconnect) as disconnected:
                websocket.receive_json()
            assert disconnected.value.code == close_code

    assert reason in caplog.text
    assert secret not in caplog.text
    assert registry.connections == {}
