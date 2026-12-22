import ssl
from email.message import EmailMessage
from unittest.mock import MagicMock

import pytest

from app.modules.mail import service


def _message() -> EmailMessage:
    msg = EmailMessage()
    msg["To"] = "a@example.com"
    msg.set_content("hi")
    return msg


@pytest.mark.test_id("WB-110")
def test_tls_context_verifies_certificate_and_hostname():
    ctx = service._tls_context()
    assert ctx.verify_mode == ssl.CERT_REQUIRED
    assert ctx.check_hostname is True


@pytest.mark.test_id("WB-111")
@pytest.mark.parametrize("use_ssl", [True, False])
def test_deliver_passes_verifying_context(monkeypatch, use_ssl):
    monkeypatch.setattr(service.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(service.settings, "SMTP_USE_SSL", use_ssl)
    monkeypatch.setattr(service.settings, "SMTP_USE_STARTTLS", True)
    monkeypatch.setattr(service.settings, "SMTP_USERNAME", None)
    client = MagicMock()
    client.__enter__.return_value = client
    factory = MagicMock(return_value=client)
    monkeypatch.setattr(service.smtplib, "SMTP_SSL" if use_ssl else "SMTP", factory)

    service._deliver(_message())

    ctx = factory.call_args.kwargs["context"] if use_ssl else client.starttls.call_args.kwargs["context"]
    assert ctx.verify_mode == ssl.CERT_REQUIRED
    assert ctx.check_hostname is True


@pytest.mark.test_id("WB-341")
def test_deliver_never_sends_in_plaintext(monkeypatch):
    monkeypatch.setattr(service.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(service.settings, "SMTP_USE_SSL", False)
    monkeypatch.setattr(service.settings, "SMTP_USE_STARTTLS", False)
    monkeypatch.setattr(service.settings, "SMTP_USERNAME", None)
    client = MagicMock()
    client.__enter__.return_value = client
    monkeypatch.setattr(service.smtplib, "SMTP", MagicMock(return_value=client))

    service._deliver(_message())

    client.starttls.assert_called_once()
    assert client.starttls.call_args.kwargs["context"].verify_mode == ssl.CERT_REQUIRED
