# Realtime Service

WebSocket gateway for live message, typing, and presence updates. Consumes Messaging and Organization events through a separate consumer process and routes deliveries through Redis when horizontally scaled.

## Scopes

- **Personal:** JWT without `org`; subscriptions authorize through Conversation Service.
- **Workspace:** JWT with `org` + `mid`; org `member.left/removed` revokes all workspace subscriptions without affecting personal sockets.

Missed messages are **not** stored here. Clients reconnect, resubscribe, and backfill from Messaging history. Queue overflow emits `connection.resync_required.v1`.

Clients establish the WebSocket without credentials in the URL, then send a
`connection.authenticate.v1` frame containing the access token as their first
message. The service registers the connection and emits `connection.ready.v1`
only after JWT validation and the fail-closed production session-revocation
check. Authentication rejection uses close code `4401`, a revoked session uses
`4403`, and an unavailable revocation check uses `1013`.

## Processes

See [docs/OPERATIONS.md](docs/OPERATIONS.md).
