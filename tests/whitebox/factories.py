import uuid

from app.modules.auth.models import User
from app.modules.workspace.models import Workspace


def make_owner(db):
    user = User(email=f"{uuid.uuid4().hex}@t.invalid", display_name="t")
    db.add(user)
    db.commit()
    return user


def make_workspace(db, owner=None, **kwargs):
    ws = Workspace(name="w", owner_id=(owner or make_owner(db)).id, **kwargs)
    db.add(ws)
    db.commit()
    return ws
