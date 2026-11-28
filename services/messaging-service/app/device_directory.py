from uuid import UUID

import httpx

from app.core import DomainError, settings


async def load_encryptable_device_ids(
    identity_id: UUID, authorization: str | None
) -> list[UUID]:
    if not authorization:
        raise DomainError(
            "E2EE_DEVICE_DIRECTORY_UNAVAILABLE",
            "Device directory is unavailable.",
            503,
        )
    try:
        async with httpx.AsyncClient(timeout=5, follow_redirects=False) as client:
            response = await client.get(
                settings().identity_service_url.rstrip("/")
                + f"/api/v1/users/{identity_id}/devices",
                headers={"Authorization": authorization},
            )
        if response.status_code in {401, 403, 404}:
            raise DomainError(
                "E2EE_DEVICE_DIRECTORY_UNAVAILABLE",
                "Device directory is unavailable.",
                503,
            )
        response.raise_for_status()
        rows = response.json()
        if not isinstance(rows, list):
            raise ValueError("device directory")
    except DomainError:
        raise
    except (httpx.HTTPError, ValueError, TypeError, KeyError) as exc:
        raise DomainError(
            "E2EE_DEVICE_DIRECTORY_UNAVAILABLE",
            "Device directory is unavailable.",
            503,
        ) from exc
    device_ids: list[UUID] = []
    for row in rows:
        if str(row.get("status") or "").upper() != "ACTIVE":
            continue
        published = row.get("keys_published")
        if published is False:
            continue
        if published is not True and row.get("registration_id") is None:
            continue
        device_ids.append(UUID(str(row["device_id"])))
    return device_ids
