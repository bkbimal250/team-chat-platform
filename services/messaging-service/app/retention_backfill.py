"""Dry-run counts for applying 5-month retention to existing messages.

Does not delete history. Do not run --stamp unless you have reviewed counts.
Stamp only writes expires_at; the expiry worker performs the wipe later.
"""

from __future__ import annotations

import argparse
import asyncio
from datetime import UTC, datetime

from sqlalchemy import func, select

from app.db import SessionLocal
from app.models import ConversationProjection, Message
from app.retention import DEFAULT_RETENTION, expires_at_from_retention, five_month_cutoff


async def counts(now: datetime | None = None) -> dict[str, int]:
    moment = now or datetime.now(UTC)
    cutoff = five_month_cutoff(moment)
    async with SessionLocal() as session:
        due = await session.scalar(
            select(func.count())
            .select_from(Message)
            .where(
                Message.status == "ACTIVE",
                Message.expires_at.is_not(None),
                Message.expires_at <= moment,
            )
        )
        unscoped = await session.scalar(
            select(func.count())
            .select_from(Message)
            .where(Message.status == "ACTIVE", Message.expires_at.is_(None))
        )
        older_than_five_months = await session.scalar(
            select(func.count())
            .select_from(Message)
            .where(
                Message.status == "ACTIVE",
                Message.expires_at.is_(None),
                Message.created_at <= cutoff,
            )
        )
        chats_without_timer = await session.scalar(
            select(func.count())
            .select_from(ConversationProjection)
            .where(ConversationProjection.disappear_after_seconds.is_(None))
        )
    return {
        "active_past_expires_at": int(due or 0),
        "active_without_expires_at": int(unscoped or 0),
        "unscoped_older_than_five_calendar_months": int(older_than_five_months or 0),
        "conversations_without_timer": int(chats_without_timer or 0),
        "five_month_cutoff": cutoff.isoformat(),
    }


async def stamp_missing_expires_at(limit: int = 500) -> int:
    """Idempotent: only rows with expires_at IS NULL. Does not delete content."""
    async with SessionLocal() as session:
        async with session.begin():
            rows = list(
                (
                    await session.scalars(
                        select(Message)
                        .where(Message.status == "ACTIVE", Message.expires_at.is_(None))
                        .order_by(Message.created_at.asc())
                        .limit(limit)
                        .with_for_update(skip_locked=True)
                    )
                ).all()
            )
            if not rows:
                return 0
            conversation_ids = {row.conversation_id for row in rows}
            projections = {
                item.id: item.disappear_after_seconds
                for item in (
                    await session.scalars(
                        select(ConversationProjection).where(
                            ConversationProjection.id.in_(conversation_ids)
                        )
                    )
                ).all()
            }
            for message in rows:
                timer = projections.get(message.conversation_id) or DEFAULT_RETENTION
                message.expires_at = expires_at_from_retention(message.created_at, timer)
            return len(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description="Message retention dry-run / stamp")
    parser.add_argument(
        "--stamp",
        action="store_true",
        help="Write expires_at on unscoped ACTIVE messages. Does not delete.",
    )
    parser.add_argument("--limit", type=int, default=500)
    args = parser.parse_args()
    if args.stamp:
        stamped = asyncio.run(stamp_missing_expires_at(args.limit))
        print({"stamped": stamped})
        return
    print(asyncio.run(counts()))


if __name__ == "__main__":
    main()
