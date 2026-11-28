import uuid

import pytest
from fastapi import HTTPException

from app.privacy import excluded_user_ids, normalize_exceptions


def test_normalize_exceptions_dedupes_and_rejects_unknown_fields():
    user = str(uuid.uuid4())
    payload = normalize_exceptions({"last_seen_visibility": [user, user]})
    assert payload["last_seen_visibility"] == [user]
    with pytest.raises(HTTPException):
        normalize_exceptions({"theme": [user]})
    with pytest.raises(HTTPException):
        normalize_exceptions({"last_seen_visibility": ["not-a-uuid"]})


def test_excluded_user_ids_parses_owner_exceptions():
    user = uuid.uuid4()
    found = excluded_user_ids(
        {"online_status_visibility": [str(user)]},
        "online_status_visibility",
    )
    assert user in found
    assert excluded_user_ids(None, "online_status_visibility") == set()
