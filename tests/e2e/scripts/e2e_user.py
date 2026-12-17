"""Create (or reuse) the E2E user and print a session JWT for it.

Run from the `server/` directory with the same environment as the API:

    python ../tests/e2e/scripts/e2e_user.py                 # token only
    python ../tests/e2e/scripts/e2e_user.py other@e2e.local # a second user

The token goes into `E2E_ACCESS_TOKEN`. Only for test stacks.
"""

import sys

from app.core.database import SessionLocal
from app.core.security import create_access_token
from app.modules.auth.models import User

# SQLAlchemy resolves relationships by name, so every model module has to be loaded before the first query.
from app.modules.billing import models as _billing  # noqa: F401
from app.modules.resources import models as _resources  # noqa: F401
from app.modules.run import models as _run  # noqa: F401
from app.modules.workspace import models as _workspace  # noqa: F401

DEFAULT_EMAIL = "e2e@tabular-hub.local"


def main() -> None:
    email = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_EMAIL
    with SessionLocal() as db:
        user = db.query(User).filter(User.email == email).first()
        if user is None:
            user = User(email=email, display_name="E2E User")
            db.add(user)
            db.commit()
            db.refresh(user)
        print(create_access_token(str(user.id)))


if __name__ == "__main__":
    main()
