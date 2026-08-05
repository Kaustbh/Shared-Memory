"""add thread color

Revision ID: b0c8d21e7f5a
Revises: a8664f7dba30
Create Date: 2026-08-04 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'b0c8d21e7f5a'
down_revision = 'a8664f7dba30'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        'memory_threads',
        sa.Column('color', sa.String(length=32), nullable=False, server_default='#ff2d78'),
    )
    op.alter_column('memory_threads', 'color', server_default=None)


def downgrade() -> None:
    op.drop_column('memory_threads', 'color')
