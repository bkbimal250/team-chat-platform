"""Message retention timers. 5 months uses UTC calendar-month arithmetic, not a day count."""

from __future__ import annotations

import calendar
from datetime import UTC, datetime, timedelta

RETENTION_24H = 86_400
RETENTION_7D = 604_800
RETENTION_30D = 2_592_000
RETENTION_90D = 7_776_000
# Sentinel: expires_at is computed with calendar months, never timedelta(seconds=this).
RETENTION_5_MONTHS = 15_768_000

RETENTION_TIMERS = frozenset(
    {RETENTION_24H, RETENTION_7D, RETENTION_30D, RETENTION_90D, RETENTION_5_MONTHS}
)
DEFAULT_RETENTION = RETENTION_5_MONTHS
CALENDAR_MONTHS_DEFAULT = 5


def add_calendar_months(moment: datetime, months: int) -> datetime:
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    else:
        moment = moment.astimezone(UTC)
    month_index = moment.month - 1 + months
    year = moment.year + month_index // 12
    month = month_index % 12 + 1
    day = min(moment.day, calendar.monthrange(year, month)[1])
    return moment.replace(year=year, month=month, day=day)


def expires_at_from_retention(
    created: datetime, timer: int | None, now: datetime | None = None
) -> datetime | None:
    if timer is None:
        return None
    if timer == RETENTION_5_MONTHS:
        return add_calendar_months(created, CALENDAR_MONTHS_DEFAULT)
    if timer not in RETENTION_TIMERS:
        return None
    start = created if created.tzinfo else created.replace(tzinfo=UTC)
    return start.astimezone(UTC) + timedelta(seconds=timer)


def five_month_cutoff(now: datetime | None = None) -> datetime:
    moment = now or datetime.now(UTC)
    return add_calendar_months(moment, -CALENDAR_MONTHS_DEFAULT)
