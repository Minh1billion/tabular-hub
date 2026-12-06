"""widen resource_usage.size_bytes to bigint

Revision ID: e8c3a1d7f5b2
Revises: d4f6a8c2e1b9
Create Date: 2026-12-06 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'e8c3a1d7f5b2'
down_revision = 'd4f6a8c2e1b9'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column('resource_usage', 'size_bytes',
               existing_type=sa.Integer(),
               type_=sa.BigInteger(),
               existing_nullable=False)


def downgrade() -> None:
    op.alter_column('resource_usage', 'size_bytes',
               existing_type=sa.BigInteger(),
               type_=sa.Integer(),
               existing_nullable=False)
