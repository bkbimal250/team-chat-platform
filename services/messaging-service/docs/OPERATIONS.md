# Messaging Service processes

Run migrations first: `python -m alembic upgrade head`.

## API

`uvicorn app.main:app --host 0.0.0.0 --port 8004`

Set `APP_ENV=production`, `JWT_PUBLIC_KEY`, and `INTERNAL_SERVICE_TOKEN` (≥32 characters). See `.env.example`.

## Outbox publisher

`python -m app.outbox_runner`

Publishes `outbox_events` to exchange `messaging.events`.

## Authorization consumer

`python -m app.consumer_runner`

Projects conversation, organization member, media, and user block events. Required for workspace send authorization and org-member revocation.

Docker images default to the API process only; run publisher and consumer as separate processes on VPS/Kubernetes.

## Personal message deletion

Apply the existing Alembic chain (`alembic upgrade head`) before starting this
application revision; new head is `0009_personal_message_deletion`. This change
has not applied migrations automatically. Downgrade removes personal hide records
only; it does not remove shared messages.

`DELETE /api/v1/messages/{id}?scope=me` idempotently hides the message for the
authenticated user after conversation authorization. `scope=everyone` (the legacy
default) remains sender-only and emits the existing deletion event. Personal hides
never trigger shared media deletion. History returns content-free HIDDEN markers
to retain sequence cursors; clients must not display these markers. Personal hides
synchronize to other linked devices on history reload, not via a new realtime event.
Saved downloads cannot be recalled by either deletion action.
