import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.billing import models as billing_models  # noqa: F401
from app.database import Base
from app.resources import models as resources_models  # noqa: F401
from app.run import models as run_models  # noqa: F401

from factories import make_workspace


@pytest.fixture()
def db():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine, autoflush=False)()
    yield session
    session.close()
    engine.dispose()


@pytest.fixture()
def workspace(db):
    return make_workspace(db)
