from app.retention import DEFAULT_RETENTION, RETENTION_7D, normalize_retention


def test_unknown_retention_falls_back_to_five_months():
    assert normalize_retention(None) == DEFAULT_RETENTION
    assert normalize_retention(12) == DEFAULT_RETENTION
    assert normalize_retention(RETENTION_7D) == RETENTION_7D
