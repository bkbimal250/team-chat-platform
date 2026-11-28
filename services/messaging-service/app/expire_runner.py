"""Scheduled message retention.

History reads may expire a small batch as a safety net. This worker is the
primary path: batched, skip-locked, idempotent redaction. Production Compose
runs it as `messaging-expiry`; do not invoke it against shared data ad hoc.
"""

import asyncio
import logging
import os
import signal

from app.db import SessionLocal
from app.expiry import expire_due_messages

log = logging.getLogger("message-expiry")


async def run_once(limit: int = 500, max_batches: int = 10) -> int:
    total = 0
    for _ in range(max_batches):
        async with SessionLocal() as session:
            async with session.begin():
                count = await expire_due_messages(session, limit=limit)
        total += count
        if count < limit:
            break
    return total


async def run_loop(interval_seconds: int) -> None:
    stopped = asyncio.Event()
    loop = asyncio.get_running_loop()
    for event in (signal.SIGTERM, signal.SIGINT):
        try:
            loop.add_signal_handler(event, stopped.set)
        except NotImplementedError:
            signal.signal(event, lambda *_: loop.call_soon_threadsafe(stopped.set))
    failures = 0
    while not stopped.is_set():
        try:
            await run_once()
            failures = 0
        except Exception:
            failures += 1
            log.exception("message expiry batch failed (attempt %s)", failures)
            await asyncio.sleep(min(30, 2 ** min(failures, 5)))
        try:
            await asyncio.wait_for(stopped.wait(), timeout=interval_seconds)
        except TimeoutError:
            pass


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    interval = int(os.getenv("MESSAGE_EXPIRY_INTERVAL_SECONDS", "60"))
    asyncio.run(run_loop(interval))


if __name__ == "__main__":
    main()
