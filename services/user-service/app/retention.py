"""Account default for new-chat message retention."""

RETENTION_24H = 86_400
RETENTION_7D = 604_800
RETENTION_30D = 2_592_000
RETENTION_90D = 7_776_000
RETENTION_5_MONTHS = 15_768_000

RETENTION_TIMERS = frozenset(
    {RETENTION_24H, RETENTION_7D, RETENTION_30D, RETENTION_90D, RETENTION_5_MONTHS}
)
DEFAULT_RETENTION = RETENTION_5_MONTHS


def normalize_retention(seconds: int | None) -> int:
    if seconds in RETENTION_TIMERS:
        return int(seconds)
    return DEFAULT_RETENTION
