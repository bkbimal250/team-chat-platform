"""Phase 19 local latency probe. Isolated accounts only. Never prints secrets."""

from __future__ import annotations

import asyncio
import json
import time
from pathlib import Path
from uuid import uuid4

import websockets

from scripts.local.phase18_integration import (
    WS,
    call,
    register_personal,
    wait_contact,
    wait_frame,
)

LOCAL = Path(__file__).resolve().parents[2] / ".local"


def timed(name: str, fn):
    start = time.perf_counter()
    result = fn()
    ms = round((time.perf_counter() - start) * 1000, 1)
    print(f"{name} {ms}ms", flush=True)
    return result, ms


def main():
    alice, alice_phone, _, _ = register_personal("P19Alice")
    bob, bob_phone, _, _ = register_personal("P19Bob")
    if not alice or not bob:
        raise SystemExit("registration failed")
    at, bt = alice["access_token"], bob["access_token"]
    contact = wait_contact(at, bob_phone)
    if not contact:
        raise SystemExit("contacts unavailable")
    _, conversation = call(
        "/api/v1/conversations/personal/direct",
        {"contact_id": contact["id"]},
        at,
    )
    cid = conversation["id"]

    _, list_ms = timed("chat_list", lambda: call("/api/v1/conversations", token=at))
    _, hist_ms = timed(
        "history_first_page",
        lambda: call(f"/api/v1/conversations/{cid}/messages?limit=50", token=at),
    )

    async def delivery():
        async with websockets.connect(WS + bt) as recipient:
            await recipient.send(
                json.dumps({"version": 1, "type": "subscribe", "conversation_id": cid})
            )
            await wait_frame(recipient, "subscribe.ok")
            start = time.perf_counter()
            status, _ = call(
                f"/api/v1/conversations/{cid}/messages",
                {
                    "client_message_id": str(uuid4()),
                    "type": "TEXT",
                    "text": "phase19-latency",
                },
                at,
            )
            await wait_frame(recipient, "message.created.v1")
            ms = round((time.perf_counter() - start) * 1000, 1)
            print(f"message_delivery {ms}ms http={status}", flush=True)
            return ms

    async def reconnect():
        async with websockets.connect(WS + at) as socket:
            await wait_frame(socket, "connection.ready.v1")
        start = time.perf_counter()
        async with websockets.connect(WS + at) as socket:
            ready = await wait_frame(socket, "connection.ready.v1")
            ms = round((time.perf_counter() - start) * 1000, 1)
            print(
                f"ws_reconnect {ms}ms resubscribe={ready.get('payload', {}).get('resubscribe_required')}",
                flush=True,
            )
            return ms

    delivery_ms = asyncio.run(delivery())
    reconnect_ms = asyncio.run(reconnect())
    _, page_ms = timed(
        "pagination_before",
        lambda: call(
            f"/api/v1/conversations/{cid}/messages?limit=3&before_sequence=999999",
            token=bt,
        ),
    )
    payload = {
        "chat_list_ms": list_ms,
        "history_first_page_ms": hist_ms,
        "message_delivery_ms": delivery_ms,
        "ws_reconnect_ms": reconnect_ms,
        "pagination_ms": page_ms,
    }
    LOCAL.mkdir(exist_ok=True)
    (LOCAL / "phase19-perf.json").write_text(json.dumps(payload, indent=2))
    print("phase19_perf", json.dumps(payload), flush=True)


if __name__ == "__main__":
    main()
