from datetime import UTC, datetime

from app.retention import (
    RETENTION_5_MONTHS,
    RETENTION_24H,
    add_calendar_months,
    expires_at_from_retention,
    five_month_cutoff,
)


def test_calendar_months_clamps_end_of_month():
    start = datetime(2026, 1, 31, 12, 0, tzinfo=UTC)
    assert add_calendar_months(start, 5) == datetime(2026, 6, 30, 12, 0, tzinfo=UTC)


def test_five_month_retention_uses_calendar_math_not_seconds():
    created = datetime(2026, 3, 31, 8, 0, tzinfo=UTC)
    expires = expires_at_from_retention(created, RETENTION_5_MONTHS)
    assert expires == datetime(2026, 8, 31, 8, 0, tzinfo=UTC)
    assert expires != created.replace() # sentinel is not a timedelta


def test_fixed_timers_use_seconds():
    created = datetime(2026, 1, 1, tzinfo=UTC)
    assert expires_at_from_retention(created, RETENTION_24H) == datetime(
        2026, 1, 2, tzinfo=UTC
    )
    assert expires_at_from_retention(created, None) is None


def test_five_month_cutoff_is_utc_calendar():
    now = datetime(2026, 10, 17, 15, 0, tzinfo=UTC)
    assert five_month_cutoff(now) == datetime(2026, 5, 17, 15, 0, tzinfo=UTC)
