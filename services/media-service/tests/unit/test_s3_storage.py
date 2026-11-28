from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import MediaSettings
from app.durable import DurableMediaService
from app.main import app, build_media_service
from app.schemas import UploadRequest
from app.security import Principal
from app.service import MediaService
from app.storage import S3PrivateStorage, StorageError


class S3Client:
    def __init__(self):
        self.calls = []

    def generate_presigned_url(self, operation, **kwargs):
        self.calls.append((operation, kwargs))
        return f"https://private.example/{operation}"

    def head_object(self, **kwargs):
        self.calls.append(("head_object", kwargs))
        return {"ContentLength": 7, "ContentType": "image/jpeg"}

    def delete_object(self, **kwargs):
        self.calls.append(("delete_object", kwargs))
        return {}

    def head_bucket(self, **kwargs):
        self.calls.append(("head_bucket", kwargs))
        return {}

    def create_multipart_upload(self, **kwargs):
        self.calls.append(("create_multipart_upload", kwargs))
        return {"UploadId": "upload-1"}

    def list_parts(self, **kwargs):
        self.calls.append(("list_parts", kwargs))
        return {"Parts": [{"PartNumber": 1, "ETag": "etag-1", "Size": 7}]}

    def complete_multipart_upload(self, **kwargs):
        self.calls.append(("complete_multipart_upload", kwargs))
        return {}

    def abort_multipart_upload(self, **kwargs):
        self.calls.append(("abort_multipart_upload", kwargs))
        return {}


def s3_settings():
    return MediaSettings(
        _env_file=None,
        database_url="postgresql+asyncpg://media:test@database.internal/media",
        app_env="production",
        media_storage_backend="s3",
        aws_region="ap-south-1",
        media_s3_bucket="globalchat-private",
        jwt_public_key="test-public-key",
        internal_service_token="production-internal-token-32-characters",
        conversation_api_url="http://conversation.internal:8003",
    )


def test_production_storage_configuration_fails_closed():
    with pytest.raises(ValidationError, match="MEDIA_STORAGE_BACKEND=s3"):
        MediaSettings(_env_file=None, app_env="production", media_storage_backend="fake")
    with pytest.raises(ValidationError, match="AWS_REGION"):
        MediaSettings(_env_file=None, media_storage_backend="s3", media_s3_bucket="private")
    with pytest.raises(ValidationError, match="MEDIA_S3_BUCKET"):
        MediaSettings(_env_file=None, media_storage_backend="s3", aws_region="ap-south-1")
    with pytest.raises(ValidationError, match="JWT_PUBLIC_KEY"):
        MediaSettings(
            _env_file=None,
            app_env="production",
            media_storage_backend="s3",
            aws_region="ap-south-1",
            media_s3_bucket="private",
        )


def test_s3_backend_is_selected_without_static_credentials(monkeypatch):
    calls = []

    class Client:
        pass

    def create_client(*args, **kwargs):
        calls.append((args, kwargs))
        return Client()

    monkeypatch.setattr("app.storage.boto3.client", create_client)
    service = build_media_service(s3_settings())
    assert isinstance(service, DurableMediaService)
    assert isinstance(service.storage, S3PrivateStorage)
    assert service.policy.bucket == "globalchat-private"
    assert len(calls) == 1
    args, options = calls[0]
    assert args == ("s3",)
    assert options["region_name"] == "ap-south-1"
    assert options["endpoint_url"] is None
    assert options["config"].signature_version == "s3v4"
    assert options["config"].retries["total_max_attempts"] == 3


@pytest.mark.asyncio
async def test_s3_private_operations_presign_and_delete_only_server_owned_keys():
    client = S3Client()
    storage = S3PrivateStorage(region="ap-south-1", bucket="globalchat-private", client=client)
    expires = datetime.now(UTC) + timedelta(minutes=5)
    upload, headers, _ = await storage.presign_upload(
        "globalchat-private",
        "organizations/org/conversations/con/media/id/original",
        "image/jpeg",
        expires,
    )
    download = await storage.presign_download(
        "globalchat-private", "organizations/org/conversations/con/media/id/original", 300
    )
    await storage.delete(
        "globalchat-private", "organizations/org/conversations/con/media/id/original"
    )
    assert upload.endswith("put_object")
    assert download.endswith("get_object")
    assert headers == {"Content-Type": "image/jpeg"}
    put = client.calls[0][1]
    get = client.calls[1][1]
    assert put["Params"] == {
        "Bucket": "globalchat-private",
        "Key": "organizations/org/conversations/con/media/id/original",
        "ContentType": "image/jpeg",
    }
    assert get["Params"] == {
        "Bucket": "globalchat-private",
        "Key": "organizations/org/conversations/con/media/id/original",
    }
    assert all("ACL" not in call[1] for call in client.calls)


@pytest.mark.asyncio
async def test_s3_failure_is_sanitized_and_readiness_checks_private_bucket():
    class FailingClient(S3Client):
        def head_object(self, **kwargs):
            raise ClientError({"Error": {"Code": "AccessDenied"}}, "HeadObject")

        def head_bucket(self, **kwargs):
            raise ClientError({"Error": {"Code": "AccessDenied"}}, "HeadBucket")

    storage = S3PrivateStorage(
        region="ap-south-1", bucket="globalchat-private", client=FailingClient()
    )
    with pytest.raises(StorageError, match="storage request failed"):
        await storage.head("globalchat-private", "organizations/org/media/id/original")
    assert not await storage.ready()


@pytest.mark.asyncio
async def test_media_service_generates_tenant_safe_keys_and_rejects_cross_tenant_access():
    org, conversation = uuid4(), uuid4()
    owner = Principal(org, uuid4(), uuid4(), uuid4(), frozenset({conversation}))
    service = MediaService(
        S3PrivateStorage(region="ap-south-1", bucket="private", client=S3Client())
    )
    result = await service.initiate(
        owner,
        UploadRequest(
            conversation_id=conversation,
            filename="../../secret.jpg",
            mime_type="image/jpeg",
            size_bytes=7,
            media_type="image",
        ),
    )
    media = service.media[result["media_id"]]
    assert media.object_key.startswith(f"organizations/{org}/conversations/{conversation}/media/")
    assert ".." not in media.object_key
    intruder = Principal(uuid4(), uuid4(), uuid4(), uuid4(), frozenset({conversation}))
    with pytest.raises(Exception, match="media not found"):
        await service.download(intruder, media.id)


def test_health_routes_are_unauthenticated_and_report_storage_readiness():
    with TestClient(app) as client:
        assert client.get("/health/live").json() == {"status": "alive"}
        assert client.get("/health/ready").json() == {"status": "ready", "storage": "available"}
        app.state.media_service.storage.fail = True
        assert client.get("/health/ready").status_code == 503


@pytest.mark.asyncio
async def test_real_sdk_signs_private_ciphertext_urls_without_network():
    from urllib.parse import parse_qs, urlsplit

    import boto3
    from botocore.config import Config

    client = boto3.client(
        "s3",
        region_name="ap-south-1",
        aws_access_key_id="test-only",
        aws_secret_access_key="test-only",
        config=Config(signature_version="s3v4"),
    )
    storage = S3PrivateStorage(region="ap-south-1", bucket="private", client=client)
    url, headers, _ = await storage.presign_upload(
        "private",
        "personal/id/media/random/original",
        "application/octet-stream",
        datetime.now(UTC) + timedelta(seconds=300),
    )
    query = parse_qs(urlsplit(url).query)
    assert query["X-Amz-Algorithm"] == ["AWS4-HMAC-SHA256"]
    assert 1 <= int(query["X-Amz-Expires"][0]) <= 300
    assert "content-type" in query["X-Amz-SignedHeaders"][0]
    assert headers == {"Content-Type": "application/octet-stream"}
    assert "acl" not in query


@pytest.mark.asyncio
async def test_multipart_lists_every_s3_page_and_sanitizes_errors(caplog):
    from unittest.mock import Mock

    client = Mock()
    client.get_paginator.return_value.paginate.return_value = [
        {"Parts": [{"PartNumber": 1, "ETag": "a", "Size": 10}]},
        {"Parts": [{"PartNumber": 1001, "ETag": "b", "Size": 5}]},
    ]
    storage = S3PrivateStorage(region="ap-south-1", bucket="private", client=client)
    parts = await storage.list_parts("private", "opaque-key", "upload-id")
    assert [part["part_number"] for part in parts] == [1, 1001]
    client.get_paginator.assert_called_once_with("list_parts")
    client.get_paginator.return_value.paginate.assert_called_once_with(
        Bucket="private", Key="opaque-key", UploadId="upload-id"
    )
    client.get_paginator.return_value.paginate.side_effect = ClientError(
        {"Error": {"Code": "AccessDenied", "Message": "sensitive-provider-response"}}, "ListParts"
    )
    with pytest.raises(StorageError, match="storage request failed"):
        await storage.list_parts("private", "opaque-key", "upload-id")
    assert "sensitive-provider-response" not in caplog.text
    assert "opaque-key" not in caplog.text


@pytest.mark.asyncio
@pytest.mark.parametrize("category", ["image", "video", "audio", "voice", "document"])
async def test_encrypted_categories_use_opaque_s3_keys_without_file_metadata(category):
    conversation = uuid4()
    principal = Principal(uuid4(), uuid4(), uuid4(), uuid4(), frozenset({conversation}))
    client = S3Client()
    service = MediaService(S3PrivateStorage(region="ap-south-1", bucket="private", client=client))
    await service.initiate(
        principal,
        UploadRequest(
            conversation_id=conversation,
            filename="encrypted.bin",
            mime_type="application/octet-stream",
            size_bytes=64,
            media_type=category,
        ),
    )
    operation, request = client.calls[0]
    assert operation == "put_object"
    assert request["Params"]["ContentType"] == "application/octet-stream"
    assert request["Params"]["Key"].endswith("/original")
    assert "encrypted.bin" not in request["Params"]["Key"]
    assert set(request["Params"]) == {"Bucket", "Key", "ContentType"}


def test_s3_endpoint_is_not_a_bucket_uri():
    with pytest.raises(ValidationError, match="HTTP"):
        MediaSettings(
            _env_file=None,
            media_storage_backend="s3",
            aws_region="ap-south-1",
            media_s3_bucket="private",
            media_s3_endpoint_url="s3://private/prefix",
        )
    assert MediaSettings(_env_file=None, media_s3_endpoint_url="").media_s3_endpoint_url is None
