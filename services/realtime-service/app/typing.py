"""Ephemeral participant-only typing fanout using existing Redis instance delivery."""

import asyncio
import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4


class TypingBroadcaster:
    def __init__(self, registry, authorize, ttl=5):
        self.registry, self.authorize, self.ttl = registry, authorize, ttl
        self.tasks = {}
        self.active = set()

    def _claim_key(self, connection, conversation_id):
        org = connection.principal.organization_id or "personal"
        return f"realtime:typing:{org}:{conversation_id}:{connection.principal.member_id}"

    def _local_other_active(self, connection, conversation_id):
        return any(
            cid == conversation_id
            and connection_id != connection.id
            and (other := self.registry.connections.get(connection_id)) is not None
            and other.principal.organization_id == connection.principal.organization_id
            and other.principal.member_id == connection.principal.member_id
            for connection_id, cid in self.active
        )

    async def _other_active(self, connection, conversation_id):
        local = self._local_other_active(connection, conversation_id)
        metadata = self.registry.metadata_registry
        if not metadata:
            return local
        try:
            key = self._claim_key(connection, conversation_id)
            await metadata.redis.zremrangebyscore(key, "-inf", datetime.now(UTC).timestamp())
            return bool(await metadata.redis.zcard(key))
        except Exception:
            # A stale typing indicator is safer than clearing another instance's activity.
            return True

    async def broadcast(self, connection, conversation_id, active):
        org, member = connection.principal.organization_id, connection.principal.member_id
        frame = {
            "version": 1,
            "type": "typing.updated.v1",
            "payload": {
                "conversation_id": str(conversation_id),
                "member_id": str(member),
                "active": active,
                "expires_at": (datetime.now(UTC) + timedelta(seconds=self.ttl)).isoformat(),
            },
        }
        metadata = self.registry.metadata_registry
        recipients = await (
            metadata.recipients(org, conversation_id)
            if metadata
            else self.registry.recipients(org, conversation_id)
        )
        for target in recipients:
            if target.principal.organization_id != org or target.principal.member_id == member:
                continue
            try:
                await self.authorize(target.principal, conversation_id)
            except Exception:
                continue
            if target.instance_id == self.registry.instance_id:
                local = self.registry.connections.get(target.id)
                if local and conversation_id in local.subscriptions:
                    await self.registry.enqueue(local, frame)
            elif metadata:
                await metadata.redis.publish(
                    f"realtime:instance:{target.instance_id}:deliveries",
                    json.dumps(
                        {
                            "target_instance_id": target.instance_id,
                            "connection_id": target.id,
                            "organization_id": str(org) if org else None,
                            "delivery_id": str(uuid4()),
                            "event": frame,
                        }
                    ),
                )

    async def update(self, connection, conversation_id, active):
        key = (connection.id, conversation_id)
        previous = self.tasks.pop(key, None)
        if previous:
            previous.cancel()
        if active:
            self.active.add(key)
            metadata = self.registry.metadata_registry
            if metadata:
                try:
                    claim = self._claim_key(connection, conversation_id)
                    await metadata.redis.zadd(
                        claim,
                        {connection.id: datetime.now(UTC).timestamp() + self.ttl},
                    )
                    await metadata.redis.expire(claim, max(1, int(self.ttl) + 1))
                except Exception:
                    pass  # Clients still expire this transient state from expires_at.
            await self.registry.set_typing(connection, conversation_id, True)
            await self.broadcast(connection, conversation_id, True)

            async def expire():
                try:
                    await asyncio.sleep(self.ttl)
                    await self._stop(connection, conversation_id)
                finally:
                    if self.tasks.get(key) is asyncio.current_task():
                        self.tasks.pop(key, None)

            self.tasks[key] = asyncio.create_task(expire())
        else:
            await self._stop(connection, conversation_id)

    async def _stop(self, connection, conversation_id):
        key = (connection.id, conversation_id)
        if key not in self.active:
            return
        self.active.discard(key)
        metadata = self.registry.metadata_registry
        if metadata:
            try:
                await metadata.redis.zrem(
                    self._claim_key(connection, conversation_id), connection.id
                )
            except Exception:
                pass
        if not self._local_other_active(connection, conversation_id):
            await self.registry.set_typing(connection, conversation_id, False)
        if not await self._other_active(connection, conversation_id):
            await self.broadcast(connection, conversation_id, False)

    async def stop(self, connection, conversation_id):
        key = (connection.id, conversation_id)
        task = self.tasks.pop(key, None)
        if task:
            task.cancel()
        await self._stop(connection, conversation_id)

    async def remove(self, connection):
        for key in list(self.active):
            if key[0] == connection.id:
                await self.stop(connection, key[1])

    async def close(self):
        tasks = list(self.tasks.values())
        self.tasks.clear()
        self.active.clear()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
