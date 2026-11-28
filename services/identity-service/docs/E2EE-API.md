# E2EE HTTP API (Identity Service)

Public key material only. All routes require Bearer authentication unless noted.

| Method | Path | Actor |
|--------|------|--------|
| PUT | `/api/v1/devices/{device_id}/keys` | Current device only |
| POST | `/api/v1/devices/{device_id}/prekeys/replenish` | Current device only |
| GET | `/api/v1/users/{identity_id}/devices` | Any authenticated user |
| GET | `/api/v1/e2ee/prekey-bundle/{identity_id}/{device_id}` | Any authenticated user |

`PUT` body: `registration_id`, base64 `identity_key`, `signed_pre_key`, `kyber_pre_key`, optional `one_time_pre_keys[]`.

Bundle fetch atomically consumes one one-time pre-key when available.

Revoking a device deletes its E2EE rows.

Gateway routes `/api/v1/users/{uuid}/devices` and `/api/v1/e2ee/*` to Identity (see gateway `routing.py`).

Linked devices: each browser/installation keeps its own backend device UUID and Signal identity key. Password or OTP login with a new `installation_id` creates a new ACTIVE device and must not reuse another installation's UUID or private keys. QR linking still requires `authorize` then `consume`; consume without authorization is rejected. `GET /users/{id}/devices` returns every ACTIVE device so senders can encrypt to all of them except the originating device.

Messaging history, message GET, and realtime `message.created.v1` / `message.edited.v1` return only the authenticated device's ciphertext (`e2ee.device_payloads` filtered by JWT `did`). When this device has no copy, `e2ee.unavailable_reason` is `MISSING_DEVICE_COPY` — clients must not invent plaintext. Send/edit returns `E2EE_DEVICE_FANOUT_INCOMPLETE` if an ACTIVE keyed participant device is omitted.
