"""Upload and download links expire after 15 minutes."""

from unittest.mock import MagicMock

import pytest

from app.core import staging


@pytest.fixture
def presign(monkeypatch):
    client = MagicMock()
    client.generate_presigned_url.return_value = "https://s3.invalid/file"
    client.generate_presigned_post.return_value = {"url": "https://s3.invalid", "fields": {}}
    monkeypatch.setattr(staging, "_presign_client", client)
    monkeypatch.setattr(staging, "is_local", lambda: False)
    return client


@pytest.mark.test_id("WB-199")
def test_default_link_lifetime_is_fifteen_minutes():
    assert staging.settings.STAGING_URL_TTL_SECONDS == 15 * 60


@pytest.mark.test_id("WB-200")
def test_download_link_expires_after_the_configured_lifetime(presign):
    staging.presign_get("ws/out.csv", "out.csv")
    assert presign.generate_presigned_url.call_args.kwargs["ExpiresIn"] == 900


@pytest.mark.test_id("WB-201")
def test_upload_link_expires_after_the_configured_lifetime(presign):
    staging.presign_post("ws/in.csv", 1024)
    assert presign.generate_presigned_post.call_args.kwargs["ExpiresIn"] == 900


@pytest.mark.test_id("WB-202")
def test_download_link_is_sent_as_an_attachment(presign):
    staging.presign_get("ws/out.csv", "out.csv")
    params = presign.generate_presigned_url.call_args.kwargs["Params"]
    assert params["ResponseContentDisposition"] == 'attachment; filename="out.csv"'
