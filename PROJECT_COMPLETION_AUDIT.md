# GlobalChat / MiChat project completion audit

**Date:** 2026-10-17  
**Scope:** current local working tree at commit `df59034` on `main`; nine Python backend services, web chat, admin web, Flutter mobile, deployment, and tests.  
**Method:** source/configuration review plus the commands recorded below. This is a snapshot of a **dirty working tree**, not a release commit. No application code, configuration, database, or infrastructure was changed for this audit.

## Decision

**Estimated feature completion: approximately 70% (reasonable range 65–75%). Production release readiness: NO.** These are different measures: substantial backend and UI features exist, but current web typechecking fails, several integration suites cannot reach PostgreSQL, frontend test runners are blocked in this sandbox, and no current deployment/live end-to-end result was established. “Implemented” below means the code path exists; only the test table establishes what executed successfully today.

The estimate uses an explicit, subjective weighting: backend services 50% (about 78% complete collectively), user web 20% (65%), admin web 10% (70%), mobile 10% (55%), infrastructure/release operations 10% (55%). That yields about **70%**. It is not a measured test-coverage percentage or a claim that 70% of production traffic paths work.

## Module assessment

| Module | Implemented / evidence | Partial, missing, or unverified | Estimate |
| --- | --- | --- | ---: |
| Organization | Django organization, branch, team, member, invitation, role/permission and audit modules; migrations and outbox in [`services/organization-service/apps`](services/organization-service/apps) and [`events/outbox`](services/organization-service/events/outbox). | Integration tests require an isolated PostgreSQL `TEST_DATABASE_URL`; owner/admin and invitation flows were not live-verified today. Invitation delivery is still documented as a private local link in [`FRONTEND-MANUAL-TESTING.md`](docs/local-development/frontend/FRONTEND-MANUAL-TESTING.md). | 82% |
| Identity | Password login, personal/company registration, invitation acceptance, password recovery, email verification, OTP providers, QR, sessions/devices, platform authorization and E2EE device keys are represented by [`app/api/v1`](services/identity-service/app/api/v1) and migrations through `0011_device_e2ee_keys`. | DB-backed integration stopped on refused PostgreSQL connection; provider delivery, cross-service registration and production secret injection were not live-verified. Account deletion/retention workflow is not evidenced. | 82% |
| User | Profile/preferences/privacy/blocking/contact APIs, membership projection, outbox, photo expiry and public-profile visibility are in [`app/main.py`](services/user-service/app/main.py), [`app/contacts.py`](services/user-service/app/contacts.py) and [`app/profile_photos.py`](services/user-service/app/profile_photos.py). | Current people-search contract test fails against a fixture that returns `SimpleNamespace` without `id`; production impact is unproven. New privacy/photo work and `0006_group_invitation_visibility` are uncommitted and not DB-validated. Account deletion/retention is incomplete. | 68% |
| Conversation | Workspace and personal direct/group creation, membership/roles/leave/close, conversation summaries and authorization exist in [`app/api.py`](services/conversation-service/app/api.py) and migrations through `0004_personal_groups`. | One test is skipped; current summary backfill, migration state and live event propagation were not checked against a running stack. | 80% |
| Messaging | Create/history/edit/delete, reactions, delivery/read receipts and personal broadcast-list routes exist in [`app/main.py`](services/messaging-service/app/main.py); E2EE envelope migration is present. | Broker-backed, multi-device and live E2EE interoperability were not exercised today; migration state on a deployed DB is unknown. | 85% |
| Realtime | Authenticated WebSocket, subscriptions, typing, remote delivery, presence and Redis routing are in [`app/main.py`](services/realtime-service/app/main.py), [`app/presence.py`](services/realtime-service/app/presence.py) and [`app/registry.py`](services/realtime-service/app/registry.py). | Presence changes are uncommitted; no live multi-instance, Redis or RabbitMQ test ran today. A graceful-disconnect last-seen path exists, while crash/TTL expiry can leave last-seen unavailable ([`PROFILE-PRIVACY.md`](services/user-service/docs/PROFILE-PRIVACY.md)). | 72% |
| Media | Private upload authorization, multipart/signing, completion, download/delete and profile-photo paths are in [`app/main.py`](services/media-service/app/main.py) and [`app/profile_photos.py`](services/media-service/app/profile_photos.py). Production settings reject non-S3 storage. | New photo schema/code is uncommitted; current real S3 bucket policy, CORS, lifecycle, upload and deletion were not verified. | 78% |
| Notification | Persistent notification/push-token/preference/read APIs, projections, consumers and delivery worker exist in [`app/main.py`](services/notification-service/app/main.py) and [`app/delivery_worker.py`](services/notification-service/app/delivery_worker.py). Production settings require FCM credentials. | DB-backed tests cannot connect; actual FCM delivery and device-token invalidation were not verified. Admin UI intentionally lacks platform-wide read/push capabilities. | 72% |
| Gateway | Explicit service routing, upstream HTTP pooling, security headers and rate limiting exist in [`app/main.py`](services/gateway-service/app/main.py) and [`app/routing.py`](services/gateway-service/app/routing.py). | Local/public ingress, all upstream readiness, TLS, authenticated cross-service routing and failover were not live-verified today. | 85% |
| User web | Next.js chat/auth/workspace, contacts, media/voice, linked devices, notifications and settings are present under [`features`](apps/web/web-chat-app/features). | **Current typecheck fails:** [`workspace/lib/auth/session.ts`](apps/web/web-chat-app/workspace/lib/auth/session.ts) returns an object missing `device_id`, `session_id`, `expires_in` required by [`Tokens`](apps/web/web-chat-app/workspace/lib/api/contracts.ts). Vitest could not start in this sandbox. Web refresh tokens are persisted in `localStorage` ([`lib/auth/session.ts`](apps/web/web-chat-app/lib/auth/session.ts)), making XSS impact larger; hardening needs a deliberate session design. | 65% |
| Admin web | Next.js platform and tenant resource screens, role guard, registration/login, organization details, sessions and read-only notifications exist under [`features`](apps/admin-web/admin-webchat-app/features). Typecheck passed. | Platform diagnostics and cross-user capabilities lack contracts ([`KNOWN-GAPS.md`](docs/local-development/admin/KNOWN-GAPS.md)); notification UI explicitly lacks admin-wide/read/push actions ([`notifications-client.tsx`](apps/admin-web/admin-webchat-app/features/notifications/notifications-client.tsx)). Vitest could not start in this sandbox. | 70% |
| Flutter mobile | Auth, chats, groups, contacts, media, linked devices, FCM, realtime, profile/privacy/account screens and a substantial `libsignal` E2EE implementation are present under [`lib`](apps/mobile/globalchatapp/lib). | Only four test files were found; `flutter test` and direct Dart analysis did not finish in this environment. **Code-review risk:** [`realtime_client.dart`](apps/mobile/globalchatapp/lib/services/realtime/realtime_client.dart) closes the socket on `disconnect()` while `onDone` unconditionally schedules `connect()` after two seconds, with no cancellation/generation guard. This can reconnect after logout; needs targeted lifecycle validation/fix. Current mobile profile/device edits are uncommitted. | 55% |
| Infrastructure and release | [`deploy/hostinger/docker-compose.yml`](deploy/hostinger/docker-compose.yml) defines PostgreSQL, Redis, RabbitMQ, nine APIs, worker/consumer processes, gateway and Caddy; immutable GHCR SHA tags are required. AWS is retained only for private S3 per [`infrastructure/terraform/README.md`](infrastructure/terraform/README.md). | [`deploy.yml`](.github/workflows/deploy.yml) builds nine images but its deploy job is explicitly disabled. Migrations and rollout are manual ([`deploy/hostinger/README.md`](deploy/hostinger/README.md)); web/admin/mobile deployment is outside that workflow. Backup/restore, live S3/FCM and current VPS health are not verified. Local Docker API access was denied. | 55% |

## Tests and checks executed on this audit date

| Check | Actual result | Interpretation |
| --- | --- | --- |
| Gateway `pytest -q` | **72 passed** | Verified local suite. |
| Conversation `pytest -q -x` | **28 passed, 1 skipped** | Verified local suite; inspect skipped test before release. |
| Messaging `pytest -q -x` | **81 passed** | Verified local suite. |
| Media `pytest -q -x` | **55 passed** | Verified local suite; does not prove live S3. |
| Realtime `pytest -q -x` | **45 passed** | Verified local suite; does not prove multi-instance production runtime. |
| User `pytest -q -x` | **12 passed, 1 failed** | `tests/contracts/test_workspace_people.py::test_people_search_returns_tenant_member_id_without_frontend_translation` fails: fake `current_user` returns an object without `.id`, while the updated search path accesses it. Determine whether fixture or implementation is wrong. |
| Identity `pytest -q -x` | **18 passed, 1 setup error** | Company-registration integration cannot connect to PostgreSQL (`ConnectionRefusedError`); initial non-fail-fast run was stopped after repeated DB errors. |
| Organization `pytest -q` | **Did not collect** | `config/settings/test.py` requires `TEST_DATABASE_URL` for an isolated PostgreSQL database. |
| Notification `pytest tests/unit -q -x` | **1 failed** | First DB-backed delivery test cannot connect to PostgreSQL (`ConnectionRefusedError`); full suite likewise stopped at first DB-backed security test after one pass. |
| Web TypeScript | **FAIL** | Missing required token fields at `workspace/lib/auth/session.ts:17`. |
| Admin TypeScript | **PASS** | `npm run typecheck` exited 0. |
| Web/admin Vitest | **Not executed to tests** | Both failed loading `vitest.config.ts`: esbuild reported `Cannot read directory "../../../../../../..": Access is denied` in this sandbox. Do not count this as a test assertion failure. |
| Web/admin ESLint | **Inconclusive** | Both made no progress/output for 60 seconds and were interrupted; no PASS claimed. |
| Flutter test / Dart analysis | **Inconclusive** | Flutter test produced no output for 45 seconds; direct `dart analyze lib` stayed at `Analyzing lib...` for 50 seconds. Both interrupted; no PASS claimed. |
| Docker runtime | **Unavailable to auditor** | Docker named pipe returned permission denied; no container/live readiness assertion. |

No current full-system test, deployed database revision, Android/iOS release build, external S3/FCM delivery, or public HTTPS/WSS smoke result was verified. Earlier pass counts in `docs/` are historical evidence, not a substitute for today's checks.

## Prioritized remaining work

### P0 — required before a production release

1. Fix the web `Tokens` contract/typecheck failure, then run web lint, tests and production build in an environment where the runner can read its config.
2. Resolve the User people-search contract failure and rerun User tests; do not assume it is only a stale fixture until the real response is checked.
3. Start an isolated local PostgreSQL stack, provide Organization `TEST_DATABASE_URL`, and rerun Identity, Organization, Notification and all other DB-backed suites. Verify Alembic/Django heads and apply pending migrations to a disposable database before any release migration.
4. Validate a release candidate from a **clean committed tree**. Current uncommitted User/Media/Realtime/Flutter changes are not reproducible from `df59034`; run their focused tests and migration upgrade/downgrade after stabilization.
5. Run full local Gateway → services → RabbitMQ/Redis/Postgres → web/mobile smoke tests, plus S3 CORS/upload/download and FCM against correctly scoped test resources. No secret values or real OTP sends are needed for routine regression.
6. Rehearse Hostinger deployment/rollback, database backup and restore, health monitoring, and all seven service migrations. Verify HTTPS/WSS and private data-service exposure. Do not infer production health from Compose definitions.

### P1 — important product/security closure

1. Fix and test Flutter reconnect/logout lifecycle, including cancellation of delayed retries and session changes; evaluate exponential backoff and stale-subscription recovery.
2. Review browser token storage/XSS exposure and choose a session-hardening approach compatible with Gateway, refresh and WebSocket auth; preserve logout and CSRF guarantees.
3. Define and implement account deletion/export/retention across Identity, User, Media and device keys; `deleted_at` alone does not establish lifecycle compliance.
4. Complete trustworthy notification delivery/read UX where the backend contract exists, and decide actual email/invitation delivery policy instead of relying on local private links.
5. Add current Flutter widget/integration coverage for profile-photo expiry/privacy, devices/revocation, encrypted chat and FCM navigation; verify Android/iOS builds on supported machines.
6. Add supported frontend build/deploy and release-smoke steps; the current GHCR workflow only builds backend images.

### P2 — after release blockers

1. Expand platform administration contracts only for demonstrated operator needs (diagnostics, media/notification delivery, owner attribution); do not fabricate security scores.
2. Add noncritical UX/accessibility/performance tests across web/admin/mobile and test large media/multi-device edge cases.
3. Refresh the root [`README.md`](README.md), which still describes a Phase 1-only project, and consolidate historical status documents so they do not imply that old checks are current.

## Release gate

**Feature completion:** approximately **70%**.  
**Production-ready now:** **NO**.  
**Confidence:** moderate for source inventory, high for the commands that completed, low for live runtime/deployment because PostgreSQL, Docker, public endpoints and external providers were not accessible/verified during this audit.
