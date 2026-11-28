from uuid import UUID

MISSING_DEVICE_COPY = "MISSING_DEVICE_COPY"


def scope_e2ee_envelope_for_device(
    envelope: dict | None, device_id: UUID | None
) -> dict | None:
    if not envelope:
        return envelope
    payloads = list(envelope.get("device_payloads") or [])
    matched = [
        dict(row)
        for row in payloads
        if device_id is not None
        and str(row.get("device_id", "")).lower() == str(device_id).lower()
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


def scope_event_payload_for_device(payload: dict, device_id: UUID | None) -> dict:
    if "e2ee" not in payload:
        return payload
    scoped = dict(payload)
    scoped["e2ee"] = scope_e2ee_envelope_for_device(payload.get("e2ee"), device_id)
    return scoped
