import os

_TEST_ENV = {
    "DATABASE_URL": "sqlite://",
    "JWT_SECRET": "test-jwt-secret",
    "SESSION_SECRET": "test-session-secret",
    "GOOGLE_CLIENT_ID": "x",
    "GOOGLE_CLIENT_SECRET": "x",
    "GITHUB_CLIENT_ID": "x",
    "GITHUB_CLIENT_SECRET": "x",
    "OAUTH_REDIRECT_BASE_URL": "http://testserver",
    "FRONTEND_URL": "http://testserver",
    "ENGINE_BACKEND": "local",
    "ENGINE_STORAGE_ROOT": ".tm_test",
    "STRIPE_SECRET_KEY": "sk_test_x",
    "STRIPE_WEBHOOK_SECRET": "whsec_x",
    "STRIPE_PUBLISHABLE_KEY": "pk_test_x",
    "STRIPE_PRICE_ID_PRO": "price_pro",
    "STRIPE_PRICE_ID_TEAM": "price_team",
}
for _k, _v in _TEST_ENV.items():
    os.environ.setdefault(_k, _v)
