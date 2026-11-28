"""PostgreSQL-backed authoritative state for production Media operations."""

import json
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import and_, delete, exists, func, or_, select

from app.models import (
    Media,
    MediaReference,
    MediaStatus,
    OrganizationStorageUsage,
    OutboxEvent,
    PersonalStorageUsage,
    ProcessedEvent,
    RevokedOrgMember,
)
from app.service import MediaRecord, MediaService


def _record(row, reference_count: int = 0) -> MediaRecord:
    return MediaRecord(
        id=row.id,
        organization_id=row.organization_id,
        conversation_id=row.conversation_id,
        uploader_user_id=row.uploader_user_id,
        uploader_member_id=row.uploader_member_id,
        uploader_device_id=row.uploader_device_id,
        media_type=row.media_type,
        mime_type=row.mime_type,
        original_filename=row.original_filename,
        safe_filename=row.safe_filename,
        size_bytes=row.size_bytes,
        checksum_sha256=row.checksum_sha256,
        bucket=row.bucket,
        object_key=row.object_key,
        status=row.status.value if hasattr(row.status, "value") else row.status,
        thumbnail_object_key=row.thumbnail_object_key,
        uploaded_at=row.uploaded_at,
        deleted_at=row.deleted_at,
        created_at=row.created_at,
        reference_count=reference_count,
        upload_strategy=row.upload_strategy,
        multipart_upload_id=row.multipart_upload_id,
        part_size_bytes=row.part_size_bytes,
        multipart_started_at=row.multipart_started_at,
        multipart_expires_at=row.multipart_expires_at,
    )


class DurableMediaService:
    def __init__(self, storage, policy, sessions):
        self.storage = storage
        self.policy = policy
        self.sessions = sessions

    def _scope(self, method: str, args: tuple) -> dict:
        if method in {"cleanup_orphans", "cleanup_unreferenced_ready", "run_cleanup"}:
            return {"cleanup": True}
        event = args[0] if args and isinstance(args[0], dict) else None
        if method == "consume_inbound_event" and event:
            method = (
                "consume_message_event"
                if str(event.get("event_type", "")).startswith("message.")
                else "consume_organization_event"
            )
        if method == "consume_message_event" and event:
            payload = event.get("payload") or {}
            media_id = payload.get("media_id")
            return {
                "media_ids": [UUID(str(media_id))] if media_id else [],
                "event_id": event.get("event_id"),
            }
        if method == "consume_organization_event" and event:
            payload = event.get("payload") or {}
            org = event.get("organization_id")
            member = payload.get("member_id")
            return {
                "event_id": event.get("event_id"),
                "organization_id": UUID(str(org)) if org else None,
                "member_id": UUID(str(member)) if member else None,
            }
        principal = args[0] if args else None
        media_id = args[1] if len(args) > 1 and isinstance(args[1], UUID) else None
        return {
            "principal": principal,
            "media_ids": [media_id] if isinstance(media_id, UUID) else [],
        }

    async def _load_usage(self, session, service, org_id, identity_id) -> None:
        if org_id:
            row = await session.get(OrganizationStorageUsage, org_id)
            if row:
                service.usage[org_id] = {
                    "stored_bytes": row.stored_bytes,
                    "media_count": row.media_count,
                    "reserved_bytes": row.reserved_bytes,
                }
        if identity_id:
            row = await session.get(PersonalStorageUsage, identity_id)
            if row:
                service.usage[("personal", identity_id)] = {
                    "stored_bytes": row.stored_bytes,
                    "media_count": row.media_count,
                    "reserved_bytes": row.reserved_bytes,
                }

    async def _hydrate(self, session, scope: dict) -> MediaService:
        service = MediaService(self.storage, self.policy)
        rows = []
        if scope.get("cleanup"):
            pending_before = datetime.now(UTC) - timedelta(
                seconds=self.policy.pending_ttl_seconds
            )
            ready_before = datetime.now(UTC) - timedelta(
                seconds=self.policy.ready_retention_seconds
            )
            referenced = exists(
                select(MediaReference.id).where(
                    MediaReference.media_id == Media.id,
                    MediaReference.active.is_(True),
                )
            )
            rows = list(
                (
                    await session.scalars(
                        select(Media).where(
                            or_(
                                and_(
                                    Media.status.in_(
                                        [MediaStatus.PENDING, MediaStatus.UPLOADING]
                                    ),
                                    Media.created_at < pending_before,
                                ),
                                and_(
                                    Media.status == MediaStatus.READY,
                                    Media.deleted_at.is_(None),
                                    ~referenced,
                                    func.coalesce(Media.uploaded_at, Media.created_at)
                                    < ready_before,
                                ),
                            )
                        )
                    )
                ).all()
            )
        elif scope.get("media_ids"):
            rows = list(
                (await session.scalars(select(Media).where(Media.id.in_(scope["media_ids"])))).all()
            )

        media_ids = [row.id for row in rows]
        counts: dict[UUID, int] = {}
        if media_ids:
            references = (
                await session.scalars(
                    select(MediaReference).where(
                        MediaReference.media_id.in_(media_ids),
                        MediaReference.active.is_(True),
                    )
                )
            ).all()
            for reference in references:
                conversation_id = reference.conversation_id
                if conversation_id is None:
                    media_row = next((row for row in rows if row.id == reference.media_id), None)
                    conversation_id = media_row.conversation_id if media_row else None
                if conversation_id is None:
                    continue
                service.references.add(
                    (reference.media_id, str(reference.message_id), conversation_id)
                )
                counts[reference.media_id] = counts.get(reference.media_id, 0) + 1
        for row in rows:
            service.media[row.id] = _record(row, counts.get(row.id, 0))

        principal = scope.get("principal")
        org_id = getattr(principal, "organization_id", None) if principal else scope.get(
            "organization_id"
        )
        member_id = getattr(principal, "member_id", None) if principal else scope.get("member_id")
        identity_id = getattr(principal, "user_id", None) if principal else None
        if org_id and member_id:
            revoked = await session.get(RevokedOrgMember, (org_id, member_id))
            if revoked:
                service.org_membership.revoke(org_id, member_id)
        if not identity_id and rows:
            identity_id = rows[0].uploader_user_id if rows[0].organization_id is None else None
            org_id = org_id or rows[0].organization_id
        await self._load_usage(session, service, org_id, identity_id)

        event_id = scope.get("event_id")
        if event_id:
            processed = await session.get(ProcessedEvent, UUID(str(event_id)))
            if processed:
                service.processed_events.add(str(processed.event_id))
        return service

    async def _persist(self, session, service: MediaService, scope: dict | None = None) -> None:
        for item in service.media.values():
            await session.merge(
                Media(
                    id=item.id,
                    organization_id=item.organization_id,
                    conversation_id=item.conversation_id,
                    uploader_user_id=item.uploader_user_id,
                    uploader_member_id=item.uploader_member_id,
                    uploader_device_id=item.uploader_device_id,
                    media_type=item.media_type,
                    mime_type=item.mime_type,
                    original_filename=item.original_filename,
                    safe_filename=item.safe_filename,
                    size_bytes=item.size_bytes,
                    checksum_sha256=item.checksum_sha256,
                    bucket=item.bucket,
                    object_key=item.object_key,
                    thumbnail_object_key=item.thumbnail_object_key,
                    status=MediaStatus(item.status),
                    upload_strategy=item.upload_strategy,
                    multipart_upload_id=item.multipart_upload_id,
                    part_size_bytes=item.part_size_bytes,
                    multipart_started_at=item.multipart_started_at,
                    multipart_expires_at=item.multipart_expires_at,
                    created_at=item.created_at,
                    uploaded_at=item.uploaded_at,
                    deleted_at=item.deleted_at,
                )
            )
        for event_id in service.processed_events:
            await session.merge(ProcessedEvent(event_id=UUID(event_id)))
        touched = set(service.media)
        if touched:
            await session.execute(delete(MediaReference).where(MediaReference.media_id.in_(touched)))
            await session.flush()
            for media_id, message_id, conversation_id in service.references:
                if media_id not in touched:
                    continue
                session.add(
                    MediaReference(
                        media_id=media_id,
                        message_id=UUID(message_id),
                        conversation_id=conversation_id,
                        active=True,
                    )
                )
        scope = scope or {}
        principal = scope.get("principal")
        org_id = scope.get("organization_id") or getattr(principal, "organization_id", None)
        member_id = scope.get("member_id") or getattr(principal, "member_id", None)
        if org_id and member_id:
            if (org_id, member_id) in service.org_membership.revoked:
                await session.merge(
                    RevokedOrgMember(
                        organization_id=org_id,
                        member_id=member_id,
                        status="REVOKED",
                    )
                )
            else:
                await session.execute(
                    delete(RevokedOrgMember).where(
                        RevokedOrgMember.organization_id == org_id,
                        RevokedOrgMember.member_id == member_id,
                    )
                )
        for organization_id, usage in service.usage.items():
            if isinstance(organization_id, tuple):
                await session.merge(PersonalStorageUsage(identity_id=organization_id[1], **usage))
                continue
            await session.merge(
                OrganizationStorageUsage(
                    organization_id=organization_id,
                    stored_bytes=usage.get("stored_bytes", 0),
                    media_count=usage.get("media_count", 0),
                    reserved_bytes=usage.get("reserved_bytes", 0),
                )
            )
        for event in service.outbox:
            session.add(
                OutboxEvent(
                    id=UUID(event["event_id"]),
                    event_type=event["event_type"],
                    organization_id=UUID(event["organization_id"])
                    if event["organization_id"]
                    else None,
                    aggregate_id=UUID(event["aggregate_id"]),
                    payload=json.dumps(event["payload"]),
                    correlation_id=event["correlation_id"],
                    event_version=event["event_version"],
                    status=event["status"],
                )
            )

    async def _mutate(self, method, *args):
        async with self.sessions.begin() as session:
            scope = self._scope(method, args)
            service = await self._hydrate(session, scope)
            result = await getattr(service, method)(*args)
            await self._persist(session, service, scope)
            return result

    async def initiate(self, *args):
        return await self._mutate("initiate", *args)

    async def initiate_multipart(self, *args):
        return await self._mutate("initiate_multipart", *args)

    async def multipart_part_urls(self, *args):
        return await self._mutate("multipart_part_urls", *args)

    async def multipart_status(self, *args):
        return await self._mutate("multipart_status", *args)

    async def complete(self, *args):
        return await self._mutate("complete", *args)

    async def complete_multipart(self, *args):
        return await self._mutate("complete_multipart", *args)

    async def abort_multipart(self, *args):
        return await self._mutate("abort_multipart", *args)

    async def download(self, *args):
        return await self._mutate("download", *args)

    async def delete(self, *args):
        return await self._mutate("delete", *args)

    async def consume_message_event(self, *args):
        return await self._mutate("consume_message_event", *args)

    async def cleanup_orphans(self, *args):
        return await self._mutate("cleanup_orphans", *args)

    async def cleanup_unreferenced_ready(self, *args):
        return await self._mutate("cleanup_unreferenced_ready", *args)

    async def run_cleanup(self, *args):
        return await self._mutate("run_cleanup", *args)

    async def consume_inbound_event(self, *args):
        return await self._mutate("consume_inbound_event", *args)

    async def consume_organization_event(self, *args):
        return await self._mutate("consume_organization_event", *args)
