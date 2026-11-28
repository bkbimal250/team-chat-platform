from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.e2ee_envelope import scope_e2ee_envelope_for_device
from app.models import Message, MessageHidden, MessageReaction


async def reactions_for_messages(
    db: AsyncSession, message_ids: list[UUID]
) -> dict[UUID, list[dict]]:
    if not message_ids:
        return {}
    rows = (
        await db.scalars(select(MessageReaction).where(MessageReaction.message_id.in_(message_ids)))
    ).all()
    grouped: dict[UUID, list[dict]] = {}
    for row in rows:
        grouped.setdefault(row.message_id, []).append(
            {
                "member_id": str(row.member_id),
                "user_id": str(row.user_id),
                "reaction": row.reaction,
                "created_at": row.created_at.isoformat() if row.created_at else None,
            }
        )
    return grouped


def message_view(
    message: Message,
    reactions: list[dict] | None = None,
    *,
    device_id: UUID | None = None,
    hidden_for_me: bool = False,
) -> dict:
    if hidden_for_me:
        return {
            "id": str(message.id),
            "conversation_id": str(message.conversation_id),
            "sender_member_id": str(message.sender_member_id),
            "sequence": message.sequence,
            "status": "HIDDEN",
            "hidden_for_me": True,
            "created_at": message.created_at.isoformat() if message.created_at else None,
        }
    if message.deleted_at or message.status == "DELETED":
        return {
            "id": str(message.id),
            "organization_id": str(message.organization_id) if message.organization_id else None,
            "conversation_id": str(message.conversation_id),
            "sender_member_id": str(message.sender_member_id),
            "sequence": message.sequence,
            "status": "DELETED",
            "created_at": message.created_at.isoformat()
            if getattr(message, "created_at", None)
            else None,
            "deleted_at": message.deleted_at.isoformat() if message.deleted_at else None,
            "reactions": reactions or [],
        }
    payload = {
        "id": str(message.id),
        "organization_id": str(message.organization_id) if message.organization_id else None,
        "conversation_id": str(message.conversation_id),
        "sender_user_id": str(message.sender_user_id),
        "sender_member_id": str(message.sender_member_id),
        "sender_device_id": str(message.sender_device_id),
        "type": message.type,
        "text": message.text if message.type != "E2EE" else None,
        "e2ee": scope_e2ee_envelope_for_device(message.e2ee_envelope, device_id),
        "attachment": message.attachment,
        "reply_to_message_id": str(message.reply_to_message_id)
        if message.reply_to_message_id
        else None,
        "forward_from_message_id": str(message.forward_from_message_id)
        if message.forward_from_message_id
        else None,
        "forward_from_conversation_id": str(message.forward_from_conversation_id)
        if message.forward_from_conversation_id
        else None,
        "client_message_id": str(message.client_message_id),
        "sequence": message.sequence,
        "status": message.status,
        "created_at": message.created_at.isoformat() if message.created_at else None,
        "edited_at": message.edited_at.isoformat() if message.edited_at else None,
        "expires_at": message.expires_at.isoformat()
        if getattr(message, "expires_at", None)
        else None,
        "reactions": reactions or [],
    }
    return payload


async def hidden_message_ids(db: AsyncSession, ids: list[UUID], user_id: UUID) -> set[UUID]:
    if not ids:
        return set()
    return set(
        (
            await db.scalars(
                select(MessageHidden.message_id).where(
                    MessageHidden.message_id.in_(ids), MessageHidden.user_id == user_id
                )
            )
        ).all()
    )
