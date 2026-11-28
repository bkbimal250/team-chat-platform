# GlobalChat on Hostinger VPS (Docker Compose)

Production runs on a **single Linux VPS** (e.g. Hostinger KVM 2). **AWS is used only for private S3** encrypted media objects. API HTTPS and realtime WSS terminate on **Caddy** on the VPS.

## Prerequisites

- Ubuntu 22.04+ (or similar), Docker Engine 24+ and Compose v2
- DNS `A`/`AAAA` for `API_DOMAIN` and `WS_DOMAIN` pointing at the VPS
- AWS account with a **private** media bucket and IAM user (see `infrastructure/aws/s3-media/README.md`)
- Generated RS256 keypair for Identity access tokens

## 1. Clone and configure

```bash
git clone <repo> /opt/michat
cd /opt/michat/deploy/hostinger
cp .env.example .env  # only for a new installation with no existing .env
# Configure the VPS runtime values in .env; never replace an existing production .env.
```

Mount multiline PEM keys safely (recommended):

```bash
mkdir -p secrets
# Copy private/public PEM files, then in .env use file paths only if your orchestration supports it,
# or export ACCESS_TOKEN_PRIVATE_KEY / ACCESS_TOKEN_PUBLIC_KEY via a root-only env file sourced before compose.
```

URL-encode the Postgres password for compose:

```bash
python3 -c "import urllib.parse, os; print(urllib.parse.quote(os.environ['POSTGRES_PASSWORD']))"
# paste into POSTGRES_PASSWORD_URLENCODED
```

## 2. AWS S3 (media only)

1. Create bucket (SSE-S3, block public access, versioning optional).
2. Attach least-privilege policy from `infrastructure/aws/s3-media/iam-vps-media-policy.json` to an IAM **user** for the VPS.
3. Configure CORS `GET, HEAD, PUT` for your app origins; expose `ETag` for multipart (see `infrastructure/aws/s3-media/README.md`).
4. Set `AWS_REGION`, `MEDIA_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` in `.env`.

Media flow: client encrypts locally → presigned PUT (ciphertext) → `POST /api/v1/media/{id}/complete` → E2EE message body. **No bucket keys or plaintext** on the API.

## 3. Start infrastructure

The production Compose file requires an already published image SHA to be set
for every Compose invocation, even when starting only infrastructure services.
Use a SHA available in GHCR; do not use `latest`.

```bash
export IMAGE_TAG=PASTE_PUBLISHED_COMMIT_SHA_HERE
docker compose --env-file .env -f docker-compose.yml up -d postgres redis rabbitmq
docker compose --env-file .env -f docker-compose.yml ps
# wait until postgres/rabbit/redis healthy
```

## 4. Migrations (order)

Back up Postgres first. Do not run this from CI. Operator approval required.

Order is encoded in `scripts/migrate-all.sh`: organization (Django) first, then Alembic services that depend on identity/org projections.

```bash
chmod +x scripts/migrate-all.sh
IMAGE_TAG="$IMAGE_TAG" ./scripts/migrate-all.sh
```

| Step | Service | Head revision |
|------|---------|----------------|
| 1 | organization-service | Django `migrate --noinput` |
| 2 | identity-service | `0011_device_e2ee_keys` |
| 3 | user-service | `0009_message_retention` |
| 4 | conversation-service | `0005_disappearing_messages` |
| 5 | messaging-service | `0007_retention_indexes` (includes `0005_message_e2ee_envelope` and `0006_message_expiry`) |
| 6 | media-service | `0005_profile_photos` |
| 7 | notification-api | `0008_personal_preferences` |

Confirm after migrate:

```bash
IMAGE_TAG="$IMAGE_TAG" docker compose --env-file .env -f docker-compose.yml run --rm identity-service python -m alembic current
IMAGE_TAG="$IMAGE_TAG" docker compose --env-file .env -f docker-compose.yml run --rm conversation-service python -m alembic current
IMAGE_TAG="$IMAGE_TAG" docker compose --env-file .env -f docker-compose.yml run --rm messaging-service python -m alembic current
```

## 5. Start application stack

The GitHub Actions workflow builds the nine Python service images and publishes
them to GHCR with the commit SHA as the tag. Its production deployment job is
intentionally disabled. Next.js and Flutter are not containerized or deployed
by this workflow.

Before a manual rollout, confirm that the existing installation uses Compose
project `globalchat-production` and the existing named volumes. Back up
Postgres, confirm the `.env` belongs to this installation, and authenticate
the VPS Docker client to GHCR. For private packages, use a dedicated token with
`read:packages` only; supply it interactively rather than putting it in shell
history:

```bash
read -rp "GitHub username: " GHCR_USERNAME
read -rsp "GHCR read token: " GHCR_PULL_TOKEN; echo
printf '%s' "$GHCR_PULL_TOKEN" | docker login ghcr.io --username "$GHCR_USERNAME" --password-stdin
unset GHCR_PULL_TOKEN GHCR_USERNAME
```

Docker stores registry credentials in the user's Docker config. Restrict access
to that account/configuration or configure a credential helper, and rotate the
token if access is no longer needed.

After selecting a successfully built commit SHA, deploy that exact immutable
tag. The image tag is mandatory; do not use `latest`:

```bash
RELEASE_SHA=PASTE_COMMIT_SHA_HERE
IMAGE_TAG="$RELEASE_SHA" docker compose --env-file .env -f docker-compose.yml pull
IMAGE_TAG="$RELEASE_SHA" docker compose --env-file .env -f docker-compose.yml up -d --no-build
IMAGE_TAG="$RELEASE_SHA" docker compose --env-file .env -f docker-compose.yml ps
```

This updates the application containers in the existing Compose project; it
does not remove orphaned services or volumes. It does not run database
migrations. Confirm and run any required migration as a separate, backed-up,
operator-approved operation after checking schema compatibility. The existing
`scripts/migrate-all.sh` is an explicit manual tool, not part of CI/CD.

Caddy obtains TLS certificates automatically when `API_DOMAIN` / `WS_DOMAIN` resolve to this host.

## 5b. Production config that must be true before traffic

- Access tokens: `ACCESS_TOKEN_TTL=900` (15 minutes). Do not copy the local 86400-second TTL.
- Redis: gateway, identity, and realtime share `redis://redis:6379/0`. If Redis is down, protected API calls return **503 SESSION_REVOCATION_UNAVAILABLE** (fail-closed, 100ms timeout). Logout still revokes the session in Postgres.
- Rate limits: production gateway forces rate limiting when `APP_ENV=production`.
- S3: `MEDIA_STORAGE_BACKEND=s3`, private bucket, no public ACLs.
- WebSocket: clients use `wss://${WS_DOMAIN}/api/v1/realtime?token=...` (Caddy → `realtime-api:8007`).
- Workers: `messaging-expiry` (five-month / disappearing redaction) and `media-cleanup` (orphan + unreferenced READY GC) start with the stack.
- Phone OTP: identity **will not boot** until `OTP_PROVIDER` is `vonage_verify` or `sms` with credentials. Keep `AUTH_PHONE_OTP_ENABLED=false` until SMS is approved. Do not buy a provider without that approval.

## 6. Health verification

```bash
curl -fsS "https://${API_DOMAIN}/health/ready"
curl -fsS "http://localhost:8007/health/ready"   # from VPS shell via docker exec if needed
```

With a valid user token:

- `GET https://${API_DOMAIN}/api/v1/auth/me`
- `GET https://${API_DOMAIN}/api/v1/platform/services` (platform admin) — optional aggregate check

WebSocket (replace token):

`wss://${WS_DOMAIN}/api/v1/realtime?token=<access_token>`

## 7. Mobile / web clients

```bash
flutter run \
  --dart-define=API_BASE_URL=https://YOUR_API_DOMAIN \
  --dart-define=REALTIME_WSS_URL=wss://YOUR_WS_DOMAIN/api/v1/realtime
```

## Backups

- **Postgres:** snapshot `postgres_data` volume or `pg_dump` per logical database on a schedule; store off-VPS encrypted.
- **RabbitMQ / Redis:** optional; rebuild from outbox where possible. Prioritize Postgres.
- **S3:** enable versioning/lifecycle in AWS; application deletes objects on media delete API.

## Local development

Unchanged: `docker-compose.local.yml` + `python scripts/local/dev.py` on the workstation. Root `docker-compose.yml` remains a **partial dev** stack (host Postgres on `host.docker.internal`); do not use it as production.

## Rollout checklist

See `apps/mobile/globalchatapp/docs/STAGING-E2E-CHECKLIST.md` after deploy.

**Production readiness** requires your own smoke tests on this VPS — this repository does not validate a live Hostinger deployment.

## GitHub Actions prerequisites and rollback

Configure these repository Actions secrets before enabling deployment:

| Secret | Purpose |
|---|---|
| `VPS_HOST` | VPS hostname or IP |
| `VPS_USER` | SSH account that can access `/opt/michat` and run Docker Compose |
| `VPS_SSH_PRIVATE_KEY` | Private key for that account |
| `VPS_SSH_PORT` | SSH port; optional, defaults to `22` |
| `VPS_KNOWN_HOSTS` | Pinned SSH host-key entry for the VPS; do not use runtime `ssh-keyscan` trust |
| `GHCR_PULL_USERNAME` | GitHub account authorized to pull the images |
| `GHCR_PULL_TOKEN` | Read-only GHCR token with `read:packages` and access to each package |

The build job publishes only the nine service images and uses the repository's
`GITHUB_TOKEN` with `packages: write`. All matrix builds must succeed before the
deployment job could proceed. The deploy job currently has an unconditional
false condition and cannot run; it must not be enabled without explicit
production approval and a VPS readiness review.

For rollback, identify the previously deployed, successfully built commit SHA
and redeploy its images without running a migration:

```bash
RELEASE_SHA=PASTE_PREVIOUS_GOOD_COMMIT_SHA_HERE
IMAGE_TAG="$RELEASE_SHA" docker compose --env-file .env -f docker-compose.yml pull
IMAGE_TAG="$RELEASE_SHA" docker compose --env-file .env -f docker-compose.yml up -d --no-build
IMAGE_TAG="$RELEASE_SHA" docker compose --env-file .env -f docker-compose.yml ps
```

Application rollback is not necessarily a database rollback. No migration runs
automatically. If a separately approved migration has changed or removed schema
needed by the old release, restore from the verified pre-migration backup or
follow a tested, migration-specific recovery plan; do not assume the previous
image is schema-compatible.
