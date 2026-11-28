# Profile and privacy ownership

Identity remains authoritative for credentials, verification, sessions, devices, and E2EE keys. User owns display name, About, blocks, contacts, profile picture selection/expiry, and privacy choices. Media stores private picture objects. Realtime stores transient presence and the last seen timestamp in Redis. Conversation owns archive and mute settings.

The profile picture flow is `POST /api/v1/media/profile-photos/uploads`, private object PUT, `POST /api/v1/media/profile-photos/{id}/complete`, then `PUT /api/v1/users/me/photo`. The last call accepts `duration_hours: null` for Always, `24` for one day, or an integer from 1 to 8760. User reads hide expired media IDs. Signed downloads from `GET /api/v1/users/profile-photos/{id}` last at most 30 seconds and require current visibility and mutual block checks. Removal clears the user's picture reference and expiry.

Personal group creation and member addition ask User Service whether the recipient permits invitations. The default is `EVERYONE` to preserve existing behavior; users may choose `CONTACTS`, `ORGANIZATION`, or `NOBODY`. Workspace group administration continues to use organization and conversation permissions.

Contact matches include both `user_id` and `identity_id`. The mobile app uses `identity_id` to correlate personal group members and the contact's own `id` when creating a conversation. Saved contact labels take precedence over the other user's display name.

Presence is stored in Realtime Redis and each subscription and update checks the target's online privacy. Last seen is recorded on graceful disconnect and shown only when online and last-seen visibility both allow the viewer. Redis expiry means a crash or an old offline event may leave last seen unavailable.

Apply User migrations through `0006_group_invitation_visibility` and Media migration `0005_profile_photos` before enabling these API paths. Local Android emulators using the local S3-compatible endpoint may need `adb reverse tcp:9000 tcp:9000` so private signed URLs resolve from the emulator. Do not publish the media bucket.

Account deletion, long-term media purge, and disappearing messages need separate service workflows; the existing API does not claim those actions are available.
