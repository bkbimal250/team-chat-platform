from app.api.v1.auth import _account_status
from app.models.models import Identity, IdentityStatus


def test_account_status_from_enum():
    identity = Identity()
    identity.status = IdentityStatus.ACTIVE
    assert _account_status(identity) == "ACTIVE"


def test_account_status_from_string():
    identity = Identity()
    identity.status = "ACTIVE"
    assert _account_status(identity) == "ACTIVE"


def test_account_status_missing_identity():
    assert _account_status(None) is None
