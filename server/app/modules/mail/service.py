import logging
import smtplib
import ssl
import uuid
from email.message import EmailMessage
from html import escape

from app.core.config import settings

logger = logging.getLogger(__name__)

def is_configured() -> bool:
    """Check whether outgoing email is set up.

    Returns:
        bool: True when both `SMTP_HOST` and `SMTP_FROM_EMAIL` are set.
    """
    return bool(settings.SMTP_HOST and settings.SMTP_FROM_EMAIL)

def build_workspace_url(workspace_id: uuid.UUID) -> str:
    """Build the frontend link to a workspace.

    Args:
        workspace_id (uuid.UUID): Workspace id.
    Returns:
        str: `<FRONTEND_URL>/app/<workspace_id>`.
    """
    return f"{settings.FRONTEND_URL.rstrip('/')}/app/{workspace_id}"

def _single_line(value: str) -> str:
    """Collapse all whitespace (including newlines) into single spaces.

    Args:
        value (str): User-controlled text such as a display name.
    Returns:
        str: One-line text, safe to use in email headers.
    """
    return " ".join(value.split())

def _smtp_password() -> str:
    """Clean the configured SMTP password.

    Returns:
        str: Password without surrounding quotes/whitespace; spaces removed for Gmail app passwords.
    """
    password = (settings.SMTP_PASSWORD or "").strip().strip("\"'")
    # Google displays app passwords in groups separated by spaces, but the real password has none.
    if (settings.SMTP_HOST or "").strip().lower().endswith("gmail.com"):
        password = "".join(password.split())
    return password

def _tls_context() -> ssl.SSLContext:
    """Build the TLS context used for SMTP, with certificate and hostname verification enforced.

    Returns:
        ssl.SSLContext: Context that rejects servers without a valid certificate for the configured host.
    """
    context = ssl.create_default_context()
    context.check_hostname = True
    context.verify_mode = ssl.CERT_REQUIRED
    return context

def _deliver(message: EmailMessage) -> None:
    """Send a message through the configured SMTP server (implicit SSL, otherwise mandatory STARTTLS; optional login).

    Args:
        message (EmailMessage): Fully built message.
    Raises:
        smtplib.SMTPException | OSError: Connection or delivery failure.
    """
    timeout = settings.SMTP_TIMEOUT_SECONDS
    if settings.SMTP_USE_SSL:
        with smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=timeout, context=_tls_context()) as client:
            _login_and_send(client, message)
    else:
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=timeout) as client:
            client.starttls(context=_tls_context())
            _login_and_send(client, message)


def _login_and_send(client: smtplib.SMTP, message: EmailMessage) -> None:
    """Authenticate if credentials are configured, then send over an already-encrypted connection.

    Args:
        client (smtplib.SMTP): Connected client with TLS established.
        message (EmailMessage): Fully built message.
    """
    if settings.SMTP_USERNAME:
        client.login(settings.SMTP_USERNAME, _smtp_password())
    client.send_message(message)

def send_workspace_invitation(
    *,
    to_email: str,
    inviter_name: str,
    workspace_name: str,
    workspace_id: uuid.UUID,
    has_account: bool,
) -> bool:
    """Email a workspace invitation (HTML + plain text).

    Args:
        to_email (str): Recipient address.
        inviter_name (str): Name shown as the inviter.
        workspace_name (str): Name of the workspace.
        workspace_id (uuid.UUID): Used to build the link in the email.
        has_account (bool): True if the recipient already has an account (changes the call to action).
    Returns:
        bool: True if sent; False if SMTP is not configured or delivery failed (never raises).
    """
    if not is_configured():
        logger.warning("SMTP is not configured; skipping invitation email to %s", to_email)
        return False

    inviter = _single_line(inviter_name)
    workspace = _single_line(workspace_name)
    url = build_workspace_url(workspace_id)
    action = "Open the workspace" if has_account else "Sign in to join"

    message = EmailMessage()
    message["Subject"] = f"{inviter} invited you to \"{workspace}\" on Tabular Hub"
    message["From"] = f"{_single_line(settings.SMTP_FROM_NAME)} <{settings.SMTP_FROM_EMAIL}>"
    message["To"] = to_email
    message.set_content(
        f"{inviter} invited you to collaborate on the workspace \"{workspace}\" on Tabular Hub.\n\n"
        f"{action}: {url}\n\n"
        f"Sign in with {to_email} to get access.\n"
    )
    # User-controlled values are HTML-escaped in the HTML part; the plain-text part needs no escaping.
    message.add_alternative(
        f"<p><b>{escape(inviter)}</b> invited you to collaborate on the workspace <b>{escape(workspace)}</b> on Tabular Hub.</p>"
        f"<p><a href=\"{escape(url, quote=True)}\">{action}</a></p>"
        f"<p>Sign in with <b>{escape(to_email)}</b> to get access.</p>",
        subtype="html",
    )

    try:
        _deliver(message)
    except Exception:
        logger.exception("Failed to send invitation email to %s", to_email)
        return False
    return True
