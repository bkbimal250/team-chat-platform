"""Short-lived personal conversation authorize cache.

Personal history/send currently round-trips conversation-service on every
request. Successful allows are reused for a few seconds so pagination and
gap-fill skip that hop. Denies are never cached.
"""

from __future__ import annotations

import time
from uuid import UUID

_TTL_SECONDS = 20.0
_MAX_ENTRIES = 1024
_store: dict[tuple[str, str], float] = {}


def _key(user_id: UUID, conversation_id: UUID) -> tuple[str, str]:
    return (str(user_id), str(conversation_id))


def allows(user_id: UUID, conversation_id: UUID) -> bool:
    key = _key(user_id, conversation_id)
    expires = _store.get(key)
    if expires is None:
        return False
    if expires < time.monotonic():
        _store.pop(key, None)
        return False
    return True


def remember(user_id: UUID, conversation_id: UUID) -> None:
    if len(_store) >= _MAX_ENTRIES:
        _store.clear()
    _store[_key(user_id, conversation_id)] = time.monotonic() + _TTL_SECONDS


def clear() -> None:
    _store.clear()
