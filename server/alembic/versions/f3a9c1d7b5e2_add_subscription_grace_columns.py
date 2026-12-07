"""add subscriptions.past_due_since and subscriptions.over_quota_since

Revision ID: f3a9c1d7b5e2
Revises: a7d3c9e5b210
Create Date: 2026-12-08 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'f3a9c1d7b5e2'
down_revision = 'a7d3c9e5b210'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('subscriptions', sa.Column('past_due_since', sa.DateTime(timezone=True), nullable=True))
    op.add_column('subscriptions', sa.Column('over_quota_since', sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE subscriptions SET past_due_since = CURRENT_TIMESTAMP WHERE status = 'past_due'")


def downgrade() -> None:
    op.drop_column('subscriptions', 'over_quota_since')
    op.drop_column('subscriptions', 'past_due_since')
