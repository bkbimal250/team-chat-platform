"""Per-chat and default message retention. New chats inherit the creator preference."""

from __future__ import annotations

from uuid import UUID

import httpx

from app.core import settings

RETENTION_24H = 86_400
RETENTION_7D = 604_800
RETENTION_30D = 2_592_000
RETENTION_90D = 7_776_000
RETENTION_5_MONTHS = 15_768_000

RETENTION_TIMERS = frozenset(
    {RETENTION_24H, RETENTION_7D, RETENTION_30D, RETENTION_90D, RETENTION_5_MONTHS}
)
DEFAULT_RETENTION = RETENTION_5_MONTHS


def normalize_retention(seconds: int | None) -> int | None:
    if seconds is None:
        return None
    if seconds not in RETENTION_TIMERS:
        return None
    return seconds


async def creator_retention_seconds(actor: UUID) -> int:
    try:
        async with httpx.AsyncClient(timeout=5, follow_redirects=False) as client:
            response = await client.post(
                settings().user_service_url.rstrip("/") + "/internal/v1/users/retention-preference",
                headers={"X-Internal-Service-Token": settings().internal_service_token},
                json={"user_ids": [str(actor)]},
            )
        if response.status_code != 200:
            return DEFAULT_RETENTION
        value = (response.json().get("policies") or {}).get(str(actor))
        if value in RETENTION_TIMERS:
            return int(value)
    except (httpx.HTTPError, ValueError, TypeError):
        pass
    return DEFAULT_RETENTION
