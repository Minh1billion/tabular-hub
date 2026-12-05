"""Thiet lap bien moi truong gia lap truoc khi import `app.*` (khong can DB/Redis/Stripe/S3 that)."""
import os

_DEFAULTS = {
    "DATABASE_URL": "sqlite:///./test_whitebox.db",
    "JWT_SECRET": "test-jwt-secret",
    "SESSION_SECRET": "test-session-secret",
    "GOOGLE_CLIENT_ID": "x",
    "GOOGLE_CLIENT_SECRET": "x",
    "GITHUB_CLIENT_ID": "x",
    "GITHUB_CLIENT_SECRET": "x",
    "OAUTH_REDIRECT_BASE_URL": "http://localhost:8000",
    "FRONTEND_URL": "http://localhost:5173",
    "STRIPE_SECRET_KEY": "sk_test_x",
    "STRIPE_WEBHOOK_SECRET": "whsec_x",
    "STRIPE_PUBLISHABLE_KEY": "pk_test_x",
    "STRIPE_PRICE_ID_PRO": "price_pro",
    "STRIPE_PRICE_ID_TEAM": "price_team",
    "ENGINE_BACKEND": "local",
}
for key, value in _DEFAULTS.items():
    os.environ.setdefault(key, value)
