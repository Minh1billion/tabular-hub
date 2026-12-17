from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_accessible_workspace, get_current_user
from app.core.database import get_db
from app.core.exceptions import AppError
from app.modules.auth.models import User
from app.modules.billing import checkout, service, webhooks
from app.modules.billing.schemas import CheckoutRequest, CheckoutResponse, PlanRead, PortalResponse, SubscriptionRead
from app.modules.workspace.models import Workspace

router = APIRouter(prefix="/billing", tags=["billing"])

@router.get("/plans", response_model=list[PlanRead])
def plans():
    """List the available plans with prices and limits.

    \f
    Returns:
        list[PlanRead]: One entry per tier.
    """
    return checkout.list_plans()

@router.post("/checkout-session", response_model=CheckoutResponse)
def checkout_session(
    payload: CheckoutRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a Stripe Checkout session to start a paid subscription.

    \f
    Args:
        payload (CheckoutRequest): Tier to buy.
        db (Session): DB session.
        current_user (User): Authenticated caller.
    Returns:
        CheckoutResponse: URL to redirect the browser to.
    """
    url = checkout.create_checkout_session(db, current_user, payload.tier)
    return CheckoutResponse(url=url)

@router.post("/change-plan", response_model=SubscriptionRead)
def change_plan(
    payload: CheckoutRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upgrade an existing subscription immediately (with proration).

    \f
    Args:
        payload (CheckoutRequest): Higher tier to move to.
        db (Session): DB session.
        current_user (User): Authenticated caller.
    Returns:
        SubscriptionRead: Updated subscription overview.
    """
    return checkout.change_plan(db, current_user, payload.tier)

@router.post("/portal-session", response_model=PortalResponse)
def portal_session(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a Stripe billing portal session (payment methods, downgrade, cancel).

    \f
    Args:
        db (Session): DB session.
        current_user (User): Authenticated caller.
    Returns:
        PortalResponse: URL to redirect the browser to.
    """
    url = checkout.create_portal_session(db, current_user)
    return PortalResponse(url=url)

@router.get("/subscription", response_model=SubscriptionRead)
def subscription(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get the caller's own subscription and usage.

    \f
    Args:
        db (Session): DB session.
        current_user (User): Authenticated caller.
    Returns:
        SubscriptionRead: Plan, limits and usage.
    """
    return service.get_subscription_overview(db, current_user.id)

@router.get("/workspaces/{workspace_id}/subscription", response_model=SubscriptionRead)
def workspace_subscription(
    workspace: Workspace = Depends(get_accessible_workspace),
    db: Session = Depends(get_db),
):
    """Get the plan of a workspace's owner (limits that apply inside that workspace).

    \f
    Args:
        workspace (Workspace): Workspace the caller can access.
        db (Session): DB session.
    Returns:
        SubscriptionRead: The owner's plan, limits and usage.
    """
    return service.get_subscription_overview(db, workspace.owner_id)

@router.post("/webhook/stripe", status_code=status.HTTP_204_NO_CONTENT)
async def stripe_webhook(request: Request, db: Session = Depends(get_db)):
    """Receive Stripe webhook events (HTTP 204); the signature is verified before anything is processed.

    \f
    Args:
        request (Request): Raw request; the body must be unmodified for signature checking.
        db (Session): DB session.
    Raises:
        AppError: Invalid signature or processing failure.
    """
    payload = await request.body()
    sig_header = request.headers.get("stripe-signature", "")
    try:
        webhooks.handle_webhook_event(db, payload, sig_header)
    # Any failure returns an error status so Stripe retries the event later.
    except Exception as exc:
        raise AppError(f"Webhook error: {exc}")