from unittest.mock import MagicMock

import pytest

from app.core import staging


@pytest.fixture
def s3(monkeypatch):
    client = MagicMock()
    client.head_object.return_value = {"ContentLength": 5}
    monkeypatch.setattr(staging, "_client", client)
    monkeypatch.setattr(staging, "is_local", lambda: False)
    return client


def _run_all_calls():
    staging.delete("ws/key.csv")
    staging.exists("ws/key.csv")
    staging.size("ws/key.csv")


@pytest.mark.test_id("WB-190")
@pytest.mark.parametrize("owner", [None, ""])
def test_bucket_owner_omitted_when_not_configured(s3, monkeypatch, owner):
    monkeypatch.setattr(staging.settings, "STAGING_S3_EXPECTED_BUCKET_OWNER", owner)
    _run_all_calls()
    assert "ExpectedBucketOwner" not in s3.delete_object.call_args.kwargs
    assert "ExpectedBucketOwner" not in s3.head_object.call_args.kwargs


@pytest.mark.test_id("WB-191")
def test_bucket_owner_sent_when_configured(s3, monkeypatch):
    monkeypatch.setattr(staging.settings, "STAGING_S3_EXPECTED_BUCKET_OWNER", "123456789012")
    _run_all_calls()
    assert s3.delete_object.call_args.kwargs["ExpectedBucketOwner"] == "123456789012"
    assert s3.head_object.call_args.kwargs["ExpectedBucketOwner"] == "123456789012"
