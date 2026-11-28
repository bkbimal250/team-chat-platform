"""Privacy exception lists: people excluded even when a visibility mode would allow them."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import HTTPException

EXCEPTION_FIELDS = frozenset(
    {
        "last_seen_visibility",
        "online_status_visibility",
        "profile_photo_visibility",
        "about_visibility",
        "group_invitation_visibility",
    }
)
MAX_EXCEPTIONS = 50


def normalize_exceptions(raw: Any) -> dict[str, list[str]]:
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise HTTPException(422, "privacy_exceptions must be an object")
    out: dict[str, list[str]] = {}
    for key, value in raw.items():
        if key not in EXCEPTION_FIELDS:
            raise HTTPException(422, "unknown privacy exception field")
        if not isinstance(value, list):
            raise HTTPException(422, "privacy exception values must be lists of user ids")
        if len(value) > MAX_EXCEPTIONS:
            raise HTTPException(422, f"at most {MAX_EXCEPTIONS} exceptions per field")
        seen: set[str] = set()
        ids: list[str] = []
        for item in value:
            try:
                parsed = str(uuid.UUID(str(item)))
            except (ValueError, TypeError) as exc:
                raise HTTPException(422, "privacy exceptions must be user UUIDs") from exc
            if parsed not in seen:
                seen.add(parsed)
                ids.append(parsed)
        if ids:
            out[key] = ids
    return out


def excluded_user_ids(exceptions: dict | None, field: str) -> set[uuid.UUID]:
    if not exceptions:
        return set()
    values = exceptions.get(field) or []
    out: set[uuid.UUID] = set()
    for item in values:
        try:
            out.add(uuid.UUID(str(item)))
        except (ValueError, TypeError):
            continue
    return out
