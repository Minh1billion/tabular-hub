"""add role to workspace invitations

Revision ID: d4f6a8c2e1b9
Revises: c4e8b2a71d05
Create Date: 2026-12-04 14:25:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'd4f6a8c2e1b9'
down_revision = 'c4e8b2a71d05'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('workspace_invitations', sa.Column('role', sa.String(), server_default='member', nullable=False))


def downgrade() -> None:
    with op.batch_alter_table('workspace_invitations') as batch_op:
        batch_op.drop_column('role')
