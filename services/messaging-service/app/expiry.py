"""Wipe ciphertext and attachments for expired retention / disappearing messages."""

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Message


def redact_expired_message(message: Message, now: datetime | None = None) -> bool:
    moment = now or datetime.now(UTC)
    if message.status == "DELETED" or not message.expires_at or message.expires_at > moment:
        return False
    message.status = "DELETED"
    message.deleted_at = moment
    message.text = None
    message.e2ee_envelope = None
    message.attachment = None
    return True


async def expire_due_messages(
    db: AsyncSession,
    conversation_id: UUID | None = None,
    limit: int = 200,
    correlation_id: str = "",
) -> int:
    now = datetime.now(UTC)
    query = (
        select(Message)
        .where(
            Message.status == "ACTIVE",
            Message.expires_at.is_not(None),
            Message.expires_at <= now,
        )
        .order_by(Message.expires_at.asc())
        .limit(limit)
        .with_for_update(skip_locked=True)
    )
    if conversation_id is not None:
        query = query.where(Message.conversation_id == conversation_id)
    from app.services import event as outbox_event

    rows = list((await db.scalars(query)).all())
    changed = 0
    for message in rows:
        media_id = (getattr(message, "attachment", None) or {}).get("media_id")
        if redact_expired_message(message, now):
            extra = {}
            if media_id:
                extra["media_id"] = media_id
            db.add(
                outbox_event(
                    message, "message.deleted.v1", correlation_id or "expiry", **extra
                )
            )
            changed += 1
    return changed
