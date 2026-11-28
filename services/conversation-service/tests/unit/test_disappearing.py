from app.retention import DEFAULT_RETENTION, RETENTION_5_MONTHS, RETENTION_TIMERS
from app.schemas import DISAPPEAR_TIMERS


def test_disappear_timers_are_fixed_server_values():
    assert DISAPPEAR_TIMERS == RETENTION_TIMERS
    assert DEFAULT_RETENTION == RETENTION_5_MONTHS
    assert 2_592_000 in DISAPPEAR_TIMERS

