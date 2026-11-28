from datetime import UTC, datetime
from uuid import UUID

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.authz_cache import allows as personal_authz_cached
from app.authz_cache import remember as remember_personal_authz
from app.core import DomainError, settings
from app.device_directory import load_encryptable_device_ids
from app.e2ee_envelope import payload_device_ids
from app.models import (
    BlockProjection,
    ConversationMemberProjection,
    ConversationProjection,
    ConversationReadState,
    ConversationSequence,
    MediaProjection,
    Message,
    OrganizationMemberProjection,
    OutboxEvent,
)
from app.retention import expires_at_from_retention
from app.security import Principal


async def resolve_contact_identity(actor: UUID, contact_id: UUID) -> UUID:
    try:
        async with httpx.AsyncClient(timeout=5, follow_redirects=False) as client:
            response = await client.post(
                settings().user_service_url.rstrip("/") + "/internal/v1/contacts/authorize",
                headers={"X-Internal-Service-Token": settings().internal_service_token},
                json={"identity_id": str(actor), "contact_id": str(contact_id)},
            )
        if response.status_code in {403, 404}:
            raise DomainError("CONTACT_UNAVAILABLE", "Contact is unavailable.", 404)
        response.raise_for_status()
        return UUID(response.json()["identity_id"])
    except DomainError:
        raise
    except (httpx.HTTPError, ValueError, KeyError):
        raise DomainError(
            "CONTACT_UNAVAILABLE", "Contact authorization is unavailable.", 503
        ) from None


async def blocked_between(db: AsyncSession, user_a: UUID, user_b: UUID) -> bool:
    if user_a == user_b:
        return False
    blocked = await db.scalar(
        select(BlockProjection.id).where(
            (
                (BlockProjection.blocker_user_id == user_a)
                & (BlockProjection.blocked_user_id == user_b)
            )
            | (
                (BlockProjection.blocker_user_id == user_b)
                & (BlockProjection.blocked_user_id == user_a)
            )
        )
    )
    return bool(blocked)


async def ensure_org_member_active(db: AsyncSession, p: Principal):
    if p.organization_id is None:
        return
    row = await db.scalar(
        select(OrganizationMemberProjection).where(
            OrganizationMemberProjection.organization_id == p.organization_id,
            OrganizationMemberProjection.member_id == p.member_id,
            OrganizationMemberProjection.status == "ACTIVE",
        )
    )
    if row is None:
        raise DomainError("CONVERSATION_FORBIDDEN", "Conversation access is unavailable.", 403)


async def authorize(db: AsyncSession, p: Principal, conversation_id: UUID):
    await ensure_org_member_active(db, p)
    if p.organization_id is None:
        if personal_authz_cached(p.user_id, conversation_id):
            return None
        try:
            async with httpx.AsyncClient(timeout=5, follow_redirects=False) as client:
                response = await client.post(
                    settings().conversation_service_url.rstrip("/")
                    + f"/internal/v1/conversations/{conversation_id}/authorize",
                    headers={"X-Internal-Service-Token": settings().internal_service_token},
                    json={
                        "organization_id": None,
                        "member_id": str(p.member_id),
                        "identity_id": str(p.user_id),
                    },
                )
            response.raise_for_status()
            data = response.json()
            if (
                data.get("allowed") is not True
                or data.get("organization_id") is not None
                or data.get("conversation_id") != str(conversation_id)
                or data.get("member_id") != str(p.user_id)
            ):
                raise DomainError(
                    "CONVERSATION_FORBIDDEN", "Conversation access is unavailable.", 403
                )
            remember_personal_authz(p.user_id, conversation_id)
        except (httpx.HTTPError, ValueError):
            raise DomainError(
                "CONVERSATION_FORBIDDEN", "Conversation access is unavailable.", 403
            ) from None
        return None
    conversation = await db.scalar(
        select(ConversationProjection).where(
            ConversationProjection.id == conversation_id,
            ConversationProjection.organization_id == p.organization_id,
        )
    )
    member = await db.scalar(
        select(ConversationMemberProjection).where(
            ConversationMemberProjection.conversation_id == conversation_id,
            ConversationMemberProjection.organization_id == p.organization_id,
            ConversationMemberProjection.member_id == p.member_id,
        )
    )
    if (
        not conversation
        or conversation.status != "ACTIVE"
        or not member
        or member.status != "ACTIVE"
    ):
        raise DomainError("CONVERSATION_FORBIDDEN", "Conversation access is unavailable.", 403)
    if conversation.type == "DIRECT":
        peers = list(
            (
                await db.scalars(
                    select(ConversationMemberProjection).where(
                        ConversationMemberProjection.conversation_id == conversation_id,
                        ConversationMemberProjection.organization_id == p.organization_id,
                        ConversationMemberProjection.status == "ACTIVE",
                    )
                )
            ).all()
        )
        peer_ids = [row.user_id for row in peers if row.user_id != p.user_id]
        if peer_ids and await blocked_between(db, p.user_id, peer_ids[0]):
            raise DomainError(
                "DIRECT_CONVERSATION_BLOCKED", "Direct messaging is unavailable.", 403
            )
    return conversation


def event(message: Message, event_type: str, correlation_id: str, **extra):
    payload = {
        "message_id": str(message.id),
        "organization_id": str(message.organization_id) if message.organization_id else None,
        "conversation_id": str(message.conversation_id),
        "sender_user_id": str(message.sender_user_id),
        "sender_member_id": str(message.sender_member_id),
        "sender_device_id": str(message.sender_device_id),
        "type": message.type,
        "text": message.text,
        "e2ee": getattr(message, "e2ee_envelope", None),
        "attachment": getattr(message, "attachment", None),
        "media_id": (getattr(message, "attachment", None) or {}).get("media_id"),
        "reply_to_message_id": str(message.reply_to_message_id)
        if message.reply_to_message_id
        else None,
        "forward_from_message_id": str(message.forward_from_message_id)
        if getattr(message, "forward_from_message_id", None)
        else None,
        "forward_from_conversation_id": str(message.forward_from_conversation_id)
        if getattr(message, "forward_from_conversation_id", None)
        else None,
        "client_message_id": str(message.client_message_id),
        "sequence": message.sequence,
        "status": getattr(message, "status", None),
        "created_at": message.created_at.isoformat() if message.created_at else None,
        "deleted_at": message.deleted_at.isoformat()
        if getattr(message, "deleted_at", None)
        else None,
        "expires_at": message.expires_at.isoformat()
        if getattr(message, "expires_at", None)
        else None,
        "version_at": (
            getattr(message, "deleted_at", None)
            or getattr(message, "edited_at", None)
            or message.created_at
        ).isoformat()
        if message.created_at
        else None,
    }
    payload.update(extra)
    return OutboxEvent(
        event_type=event_type,
        aggregate_id=message.id,
        organization_id=message.organization_id,
        correlation_id=correlation_id,
        payload=payload,
    )


def require_encrypted_content(projection: ConversationProjection | None, message_type: str) -> None:
    if projection is None:
        raise DomainError(
            "CONVERSATION_UNAVAILABLE", "Conversation encryption state is unavailable.", 503
        )
    if projection.e2ee_required and message_type != "E2EE":
        raise DomainError("E2EE_REQUIRED", "This conversation requires encrypted messages.", 400)


async def conversation_encryptable_devices(
    db: AsyncSession,
    conversation_id: UUID,
    origin_user_id: UUID,
    origin_device_id: UUID,
    authorization: str | None,
) -> set[UUID]:
    members = (
        await db.scalars(
            select(ConversationMemberProjection).where(
                ConversationMemberProjection.conversation_id == conversation_id,
                ConversationMemberProjection.status == "ACTIVE",
            )
        )
    ).all()
    if not members:
        raise DomainError(
            "CONVERSATION_UNAVAILABLE",
            "Conversation encryption state is unavailable.",
            503,
        )
    required: set[UUID] = set()
    for member in members:
        devices = await load_encryptable_device_ids(member.user_id, authorization)
        if member.user_id != origin_user_id and not devices:
            raise DomainError(
                "E2EE_RECIPIENT_UNAVAILABLE",
                "A participant has no encryptable devices.",
                409,
            )
        required.update(device_id for device_id in devices if device_id != origin_device_id)
    return required


async def assert_e2ee_fanout(
    db: AsyncSession,
    p: Principal,
    conversation_id: UUID,
    envelope: dict,
    authorization: str | None,
) -> None:
    required = await conversation_encryptable_devices(
        db, conversation_id, p.user_id, p.device_id, authorization
    )
    missing = required - payload_device_ids(envelope)
    if missing:
        raise DomainError(
            "E2EE_DEVICE_FANOUT_INCOMPLETE",
            "Message is missing ciphertext for an active linked device.",
            400,
        )


async def send(
    db: AsyncSession,
    p: Principal,
    conversation_id: UUID,
    body,
    correlation_id: str,
    authorization: str | None = None,
):
    await authorize(db, p, conversation_id)
    projection = await db.get(ConversationProjection, conversation_id)
    require_encrypted_content(projection, body.type)
    if body.type not in {"TEXT", "E2EE", "IMAGE", "VIDEO", "AUDIO", "VOICE", "DOCUMENT"}:
        raise DomainError("MESSAGE_TYPE_UNSUPPORTED", "Message type is unsupported.", 400)

    existing = await db.scalar(
        select(Message).where(
            Message.organization_id == p.organization_id,
            Message.conversation_id == conversation_id,
            Message.sender_device_id == p.device_id,
            Message.client_message_id == body.client_message_id,
        )
    )
    if existing:
        return existing

    forward_from_message_id = None
    forward_from_conversation_id = None
    message_type = body.type
    message_text = body.text
    e2ee_envelope = None
    attachment = None

    if body.type == "E2EE":
        e2ee_envelope = body.e2ee.model_dump(mode="json")
        await assert_e2ee_fanout(db, p, conversation_id, e2ee_envelope, authorization)
        message_text = None
        if body.media_id:
            attachment = await media_attachment(db, p, conversation_id, body)
    elif body.forward_from_message_id:
        source = await db.scalar(
            select(Message).where(
                Message.id == body.forward_from_message_id,
                Message.organization_id == p.organization_id,
                Message.deleted_at.is_(None),
            )
        )
        if not source:
            raise DomainError("FORWARD_INVALID", "Forward source is unavailable.", 400)
        if source.type == "E2EE":
            raise DomainError(
                "FORWARD_REENCRYPT_REQUIRED",
                "Encrypted messages must be re-encrypted by the sender.",
                400,
            )
        await authorize(db, p, source.conversation_id)
        forward_from_message_id = source.id
        forward_from_conversation_id = source.conversation_id
        message_type = source.type
        message_text = body.text or source.text
        attachment = source.attachment
        if message_type == "TEXT" and (not message_text or not str(message_text).strip()):
            raise DomainError("FORWARD_INVALID", "Forward source is unavailable.", 400)
    elif body.reply_to_message_id:
        reply = await db.scalar(
            select(Message).where(
                Message.id == body.reply_to_message_id,
                Message.organization_id == p.organization_id,
                Message.conversation_id == conversation_id,
                Message.deleted_at.is_(None),
            )
        )
        if not reply:
            raise DomainError("REPLY_INVALID", "Reply target is unavailable.", 400)
    elif body.type != "TEXT":
        attachment = await media_attachment(db, p, conversation_id, body)

    counter = await db.scalar(
        select(ConversationSequence)
        .where(ConversationSequence.conversation_id == conversation_id)
        .with_for_update()
    )
    if counter is None:
        counter = ConversationSequence(conversation_id=conversation_id, next_sequence=1)
        db.add(counter)
        await db.flush()
    sequence = counter.next_sequence
    counter.next_sequence += 1
    projection = await db.get(ConversationProjection, conversation_id)
    timer = getattr(projection, "disappear_after_seconds", None) if projection else None
    created = datetime.now(UTC)
    expires_at = expires_at_from_retention(created, timer)
    message = Message(
        organization_id=p.organization_id,
        conversation_id=conversation_id,
        sender_user_id=p.user_id,
        sender_member_id=p.member_id,
        sender_device_id=p.device_id,
        type=message_type,
        text=message_text,
        e2ee_envelope=e2ee_envelope,
        attachment=attachment,
        reply_to_message_id=body.reply_to_message_id,
        forward_from_message_id=forward_from_message_id,
        forward_from_conversation_id=forward_from_conversation_id,
        client_message_id=body.client_message_id,
        sequence=sequence,
        created_at=created,
        expires_at=expires_at,
    )
    db.add(message)
    await db.flush()
    mention_extra = {}
    if body.mentioned_member_ids:
        mention_extra["mentioned_member_ids"] = [
            str(member_id) for member_id in body.mentioned_member_ids
        ]
    db.add(event(message, "message.created.v1", correlation_id, **mention_extra))
    return message


async def mark(db, p, conversation_id, sequence, read, correlation_id):
    await authorize(db, p, conversation_id)
    state = await db.scalar(
        select(ConversationReadState)
        .where(
            ConversationReadState.organization_id == p.organization_id,
            ConversationReadState.conversation_id == conversation_id,
            ConversationReadState.member_id == p.member_id,
        )
        .with_for_update()
    )
    if state is None:
        state = ConversationReadState(
            organization_id=p.organization_id,
            conversation_id=conversation_id,
            member_id=p.member_id,
            last_delivered_sequence=0,
            last_read_sequence=0,
        )
        db.add(state)
    if read:
        if sequence > (state.last_delivered_sequence or 0):
            raise DomainError("READ_INVALID", "Read cannot exceed delivery.", 400)
        state.last_read_sequence = max(state.last_read_sequence or 0, sequence)
    else:
        state.last_delivered_sequence = max(state.last_delivered_sequence or 0, sequence)
    emit = True
    if read:
        emit = await personal_read_receipts_allowed(db, conversation_id, p)
    if emit:
        db.add(
            OutboxEvent(
                event_type="message.read.v1" if read else "message.delivered.v1",
                aggregate_id=conversation_id,
                organization_id=p.organization_id,
                correlation_id=correlation_id,
                payload={
                    "organization_id": str(p.organization_id) if p.organization_id else None,
                    "conversation_id": str(conversation_id),
                    "member_id": str(p.member_id),
                    "sequence": sequence,
                },
            )
        )
    return state


async def personal_read_receipts_allowed(
    db: AsyncSession, conversation_id: UUID, p: Principal
) -> bool:
    conversation = await db.get(ConversationProjection, conversation_id)
    if conversation is None or conversation.type != "DIRECT":
        return True
    members = (
        await db.scalars(
            select(ConversationMemberProjection).where(
                ConversationMemberProjection.conversation_id == conversation_id,
                ConversationMemberProjection.status == "ACTIVE",
            )
        )
    ).all()
    user_ids = list({row.user_id for row in members if row.user_id})
    if not user_ids:
        return True
    try:
        async with httpx.AsyncClient(timeout=5, follow_redirects=False) as client:
            response = await client.post(
                settings().user_service_url.rstrip("/") + "/internal/v1/users/receipt-policy",
                headers={"X-Internal-Service-Token": settings().internal_service_token},
                json={"user_ids": [str(item) for item in user_ids]},
            )
        if response.status_code != 200:
            return True
        policies = response.json().get("policies") or {}
        return all(bool(value) for value in policies.values())
    except (httpx.HTTPError, ValueError, TypeError):
        return True


async def media_attachment(db, p, conversation_id, body):
    if body.type == "TEXT":
        return None
    media = await db.get(MediaProjection, body.media_id)
    if (
        not media
        or media.organization_id != p.organization_id
        or media.conversation_id != conversation_id
        or media.uploader_member_id != p.member_id
    ):
        raise DomainError(
            "MEDIA_UNAVAILABLE", "Attachment is unavailable for this conversation.", 403
        )
    if media.status != "READY":
        raise DomainError("MEDIA_NOT_READY", "Attachment is not ready. Try again shortly.", 409)
    if body.type == "E2EE":
        if media.metadata_json.get("mime_type") != "application/octet-stream":
            raise DomainError("MEDIA_ENCRYPTION_REQUIRED", "Encrypted media is required.", 422)
    else:
        expected = "audio" if body.type == "VOICE" else body.type.lower()
        if media.metadata_json["media_type"] != expected:
            raise DomainError("MEDIA_TYPE_MISMATCH", "Attachment type does not match.", 422)
    return {"media_id": str(media.id), **media.metadata_json}
