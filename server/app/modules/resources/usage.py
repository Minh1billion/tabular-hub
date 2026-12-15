import uuid

from sqlalchemy.orm import Session

from app.modules.resources.models import ResourceUsage

def upsert_resource_usage(db: Session, *, workspace_id: uuid.UUID, key: str, size_bytes: int) -> None:
    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    elif dialect == "sqlite":
        from sqlalchemy.dialects.sqlite import insert
    else:
        row = (
            db.query(ResourceUsage)
            .filter(ResourceUsage.workspace_id == workspace_id, ResourceUsage.key == key)
            .first()
        )
        if row is not None:
            row.size_bytes = size_bytes
        else:
            db.add(ResourceUsage(workspace_id=workspace_id, key=key, size_bytes=size_bytes))
        db.flush()
        return

    stmt = insert(ResourceUsage).values(id=uuid.uuid4(), workspace_id=workspace_id, key=key, size_bytes=size_bytes)
    db.execute(
        stmt.on_conflict_do_update(
            index_elements=[ResourceUsage.workspace_id, ResourceUsage.key],
            set_={"size_bytes": stmt.excluded.size_bytes},
        )
    )
