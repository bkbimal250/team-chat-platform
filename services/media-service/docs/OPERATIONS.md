# Media Service operations

## API

`uvicorn app.main:app --host 0.0.0.0 --port 8005`

Production requires `MEDIA_STORAGE_BACKEND=s3`, external PostgreSQL, `JWT_PUBLIC_KEY`, `INTERNAL_SERVICE_TOKEN`, and `CONVERSATION_API_URL`.

## Reference consumer

`python -m app.consumer_runner`

Requires `RABBITMQ_URL` and `DATABASE_URL` (durable mode). Consumes `messaging.events` (`message.created/deleted.v1`) and `organization.events` (`member.left/removed/reactivated.v2`).

## Outbox publisher

`python -m app.outbox_runner`

Publishes pending `media.*` events to `media.events`.

## Cleanup job

`python -m app.cleanup_runner`

Runs orphan PENDING/multipart cleanup and GC for unreferenced `READY` media past retention (`MEDIA_CLEANUP_INTERVAL_SECONDS`, default 3600).

## Local AWS S3 (manual setup; live testing requires approval)

Configure the git-ignored `services/media-service/.env` yourself:

```dotenv
MEDIA_STORAGE_BACKEND=s3
AWS_REGION=replace-with-bucket-region
MEDIA_S3_BUCKET=replace-with-bucket-name-only
MEDIA_S3_ENDPOINT_URL=
AWS_ACCESS_KEY_ID=replace-with-local-access-key
AWS_SECRET_ACCESS_KEY=replace-with-local-secret-key
# AWS_SESSION_TOKEN=replace-only-for-temporary-credentials
```

Keep existing local database, RabbitMQ, JWT and conversation-service settings.
Use a bucket name only, not an `s3://` URI or bucket/prefix. Leave the endpoint
override empty for real AWS; it accepts only HTTP(S) S3-compatible endpoints.
Profiles/role credentials remain supported instead of static credentials.
Never configure AWS credentials in Web/Flutter or `NEXT_PUBLIC_*` variables.

After approval, stop the existing Media API only and start from its directory:

```powershell
uv run --env-file .env uvicorn app.main:app --host 127.0.0.1 --port 8005
```

The explicit env-file loads credentials into boto3's process environment, not
just Pydantic Settings. The general `scripts/local/dev.py` launcher overrides
storage with its local backend, endpoint and credentials; do not use it for S3
testing. Starting S3 Media/readiness can issue HeadBucket, so wait for approval
before starting it. No migrations are required. Media consumers/cleanup must use
the same storage configuration; do not start a broad cleanup loop for this test.

### Permissions and CORS to verify manually

Keep Block Public Access enabled, objects private and existing bucket encryption.
Scope object permissions to the application's existing prefixes:

- `s3:PutObject`: simple upload and multipart initiate/upload/complete.
- `s3:GetObject`: download and HEAD verification.
- `s3:DeleteObject`: existing deletion/retention cleanup.
- `s3:AbortMultipartUpload`, `s3:ListMultipartUploadParts`: multipart cleanup/resume.
- Bucket-level `s3:ListBucket`: current HeadBucket readiness probe.
- For an existing SSE-KMS bucket, verify the existing KMS key grants for
  `kms:GenerateDataKey` and `kms:Decrypt` too.

No public ACL or ACL permission is required. Keys use existing personal/tenant
UUIDs and random media IDs, without original filenames or file encryption keys.
Existing signed URLs last up to 900 seconds, or less if signing credentials
expire. Authorization is checked when issuing URLs; already issued capabilities
can remain valid until expiry. Never log or share signed URLs.

Compare this example with existing bucket CORS; this task does not apply it:

```json
[{
  "AllowedOrigins": ["http://localhost:3000"],
  "AllowedMethods": ["PUT", "GET", "HEAD"],
  "AllowedHeaders": ["content-type", "range"],
  "ExposeHeaders": ["ETag"],
  "MaxAgeSeconds": 300
}]
```

Add localhost:3001 only if actually used. S3 handles OPTIONS preflight; do not add
OPTIONS to AllowedMethods. Exposing ETag is necessary for browser multipart
completion. CORS does not grant public object access. Native Flutter does not use
browser CORS, but Flutter Web does.

References: [AWS presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html),
[AWS CORS](https://docs.aws.amazon.com/AmazonS3/latest/userguide/ManageCorsUsing.html),
[AWS multipart permissions](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html).

### Real-bucket procedure (after explicit approval only)

1. Use two authorized local devices in an existing E2EE chat with keys ready.
   Keep Web at `/`. Use only disposable nonsensitive test content.
2. Send a small supported image, video, audio/voice note and PDF. Then test a
   video/PDF above the 16 MiB multipart threshold. Confirm progress and recipient
   preview/download/decryption. Supported Web types remain JPEG/PNG/WebP,
   MP4/WebM, MP3/Ogg/WAV/WebM audio and PDF; other formats are rejected.
3. Verify raw S3 content is ciphertext with octet-stream MIME and neutral metadata.
   Confirm unauthorized users cannot obtain URLs and unsigned object access is
   denied. Do not print URLs, file keys or content in logs.
4. Interrupt an upload and explicitly retry with fresh authorization. Confirm
   failed multipart is aborted and failed encryption never uploads plaintext.
   Confirm expired download URLs can be refreshed through authenticated Media.
5. With deletion approval, delete only disposable test media/messages through
   existing APIs. Verify reference/retention cleanup, without emptying buckets,
   broad cleanup or database resets. Referenced retained media must remain intact.

Client file keys remain inside Signal message envelopes. The server cannot prove
arbitrary octet-stream bytes are ciphertext; existing MIME/envelope checks and
trusted clients enforce the flow. Devices lacking authorized keys cannot recover
plaintext from S3 alone. Retention/deletion behavior is unchanged. Client encryption
buffers files in memory, so the backend 5 GiB ceiling is not a practical guarantee
for multi-gigabyte browser/mobile files.
