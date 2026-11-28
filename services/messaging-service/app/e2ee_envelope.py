from uuid import UUID

MISSING_DEVICE_COPY = "MISSING_DEVICE_COPY"


def _same_device(left: str | None, right: UUID | str | None) -> bool:
    if left is None or right is None:
        return False
    return str(left).lower() == str(right).lower()


def payload_device_ids(envelope: dict | None) -> set[UUID]:
    ids: set[UUID] = set()
    if not envelope:
        return ids
    for row in envelope.get("device_payloads") or []:
        try:
            ids.add(UUID(str(row["device_id"])))
        except (KeyError, TypeError, ValueError):
            continue
    return ids


def scope_e2ee_envelope_for_device(
    envelope: dict | None, device_id: UUID | None
) -> dict | None:
    """Return ciphertext authorized for this backend device only.

    Historical rows with no copy for the caller are marked MISSING_DEVICE_COPY
    rather than returning another device's ciphertext.
    """
    if not envelope:
        return envelope
    payloads = list(envelope.get("device_payloads") or [])
    matched = [
        dict(row)
        for row in payloads
        if _same_device(str(row.get("device_id")), device_id)
    ]
    scoped = dict(envelope)
    if matched:
        local = matched[0]
        scoped["device_payloads"] = [local]
        if scoped.get("mode") != "group":
            scoped["ciphertext"] = local.get("ciphertext") or ""
            scoped["message_type"] = local.get("message_type", scoped.get("message_type"))
        scoped.pop("unavailable_reason", None)
        return scoped
    scoped["device_payloads"] = []
    if scoped.get("mode") != "group":
        scoped["ciphertext"] = ""
    scoped["unavailable_reason"] = MISSING_DEVICE_COPY
    return scoped
