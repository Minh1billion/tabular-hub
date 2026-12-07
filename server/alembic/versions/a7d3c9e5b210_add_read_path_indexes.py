"""add read path indexes

Revision ID: a7d3c9e5b210
Revises: e8c3a1d7f5b2
Create Date: 2026-12-06 15:00:00.000000

"""
from typing import Sequence, Union

from alembic import op

revision: str = 'a7d3c9e5b210'
down_revision: Union[str, None] = 'e8c3a1d7f5b2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    op.create_index('ix_workspaces_owner_id', 'workspaces', ['owner_id'], if_not_exists=True)
    op.create_index('ix_runs_workspace_created_at', 'runs', ['workspace_id', 'created_at'], if_not_exists=True)
    op.create_index(
        'ix_runs_workspace_kind_created_at', 'runs', ['workspace_id', 'kind', 'created_at'], if_not_exists=True
    )

def downgrade() -> None:
    op.drop_index('ix_runs_workspace_kind_created_at', table_name='runs', if_exists=True)
    op.drop_index('ix_runs_workspace_created_at', table_name='runs', if_exists=True)
    op.drop_index('ix_workspaces_owner_id', table_name='workspaces', if_exists=True)
