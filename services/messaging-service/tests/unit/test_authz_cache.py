from uuid import uuid4

from app.authz_cache import allows, clear, remember


def test_authorize_cache_hits_within_ttl():
    clear()
    user, conversation = uuid4(), uuid4()
    assert allows(user, conversation) is False
    remember(user, conversation)
    assert allows(user, conversation) is True
    assert allows(user, uuid4()) is False


def test_authorize_cache_is_user_scoped():
    clear()
    conversation = uuid4()
    remember(uuid4(), conversation)
    assert allows(uuid4(), conversation) is False
