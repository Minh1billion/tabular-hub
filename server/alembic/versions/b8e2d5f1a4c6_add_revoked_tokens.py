"""add revoked_tokens

Revision ID: b8e2d5f1a4c6
Revises: f3a9c1d7b5e2
Create Date: 2026-12-11 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


revision = 'b8e2d5f1a4c6'
down_revision = 'f3a9c1d7b5e2'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'revoked_tokens',
        sa.Column('jti', sa.String(), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('jti'),
    )
    op.create_index('ix_revoked_tokens_expires_at', 'revoked_tokens', ['expires_at'])


def downgrade() -> None:
    op.drop_index('ix_revoked_tokens_expires_at', table_name='revoked_tokens')
    op.drop_table('revoked_tokens')
