"""Identity presence with Redis TTL and authorized watch subscriptions."""

from datetime import UTC, datetime
from time import time
from uuid import UUID

import httpx

from app.auth import Principal
from app.core import ProtocolError, settings


class PresenceService:
    def __init__(self, redis=None, membership_store=None):
        self.redis = redis
        self.membership_store = membership_store

    def _presence_key(self, identity_id: UUID) -> str:
        return f"realtime:presence:{identity_id}"

    def _last_seen_key(self, identity_id: UUID) -> str:
        return f"realtime:last-seen:{identity_id}"

    async def _prune(self, identity_id: UUID) -> None:
        if not self.redis or not hasattr(self.redis, "eval"):
            return
        await self.redis.eval(
            """
            local entries = redis.call('HGETALL', KEYS[1])
            for i = 1, #entries, 2 do
                local expiry = tonumber(entries[i + 1]) or 0
                if expiry <= tonumber(ARGV[1]) then
                    redis.call('HDEL', KEYS[1], entries[i])
                end
            end
            return redis.call('HLEN', KEYS[1])
            """,
            1,
            self._presence_key(identity_id),
            time(),
        )

    async def touch(
        self, principal: Principal, ttl: int = 90, connection_id: str | None = None
    ) -> None:
        if not self.redis:
            return
        key = self._presence_key(principal.identity_id)
        await self._prune(principal.identity_id)
        was_absent = not await self.redis.exists(key)
        device_field = connection_id or str(principal.device_id)
        await self.redis.hset(key, device_field, str(time() + ttl))
        await self.redis.expire(key, ttl)
        if was_absent:
            await self._notify_watchers(principal.identity_id, True)

    async def clear(self, principal: Principal, connection_id: str | None = None) -> None:
        if not self.redis:
            return
        key = self._presence_key(principal.identity_id)
        await self._prune(principal.identity_id)
        device_field = connection_id or str(principal.device_id)
        removed = await self.redis.hdel(key, device_field)
        remaining = await self.redis.hlen(key)
        if remaining == 0:
            await self.redis.delete(key)
        if remaining == 0 and removed:
            await self.redis.hset(
                self._last_seen_key(principal.identity_id),
                "at",
                datetime.now(UTC).isoformat(),
            )
            await self.redis.expire(self._last_seen_key(principal.identity_id), 30 * 86400)
            await self._notify_watchers(principal.identity_id, False)

    async def _notify_watchers(self, identity_id: UUID, online: bool) -> None:
        callback = getattr(self, "_notify_watchers_callback", None)
        if callback:
            await callback(identity_id, online)

    async def authorize_watch(self, watcher: Principal, target_id: UUID) -> bool:
        if watcher.identity_id == target_id:
            return True
        configured = settings()
        if not configured.user_service_url or not configured.internal_service_token:
            raise ProtocolError("PRESENCE_FORBIDDEN", "Presence is unavailable.")
        try:
            async with httpx.AsyncClient(timeout=5.0, follow_redirects=False) as client:
                response = await client.post(
                    f"{configured.user_service_url.rstrip('/')}/internal/v1/contacts/presence-permission",
                    headers={"X-Internal-Service-Token": configured.internal_service_token},
                    json={
                        "identity_id": str(watcher.identity_id),
                        "target_identity_id": str(target_id),
                    },
                )
            if response.status_code not in {200, 404, 403}:
                response.raise_for_status()
            if response.status_code != 200 or response.json().get("allowed") is not True:
                raise ProtocolError("PRESENCE_FORBIDDEN", "Presence is unavailable.")
            return response.json().get("last_seen_allowed") is True
        except (httpx.HTTPError, ValueError, TypeError):
            raise ProtocolError("PRESENCE_FORBIDDEN", "Presence is unavailable.") from None

    async def last_seen(self, identity_id: UUID) -> str | None:
        if not self.redis:
            return None
        value = await self.redis.hget(self._last_seen_key(identity_id), "at")
        return value.decode() if isinstance(value, bytes) else value

    async def snapshot(self, identity_id: UUID, *, allow_last_seen: bool = False) -> dict:
        if not self.redis:
            return {"identity_id": str(identity_id), "online": False}
        await self._prune(identity_id)
        online = bool(await self.redis.hlen(self._presence_key(identity_id)))
        result = {
            "identity_id": str(identity_id),
            "online": online,
        }
        if not online and allow_last_seen:
            result["last_seen_at"] = await self.last_seen(identity_id)
        return result
