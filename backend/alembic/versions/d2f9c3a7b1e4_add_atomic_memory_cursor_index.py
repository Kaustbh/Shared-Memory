"""add atomic memory cursor pagination index

Revision ID: d2f9c3a7b1e4
Revises: 83ed56c18bd9, c4f1a2b3d4e5
Create Date: 2026-10-18
"""

from typing import Sequence, Union

from alembic import op


revision: str = "d2f9c3a7b1e4"
down_revision: Union[str | tuple[str, str], None] = ("83ed56c18bd9", "c4f1a2b3d4e5")
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


INDEX_NAME = "ix_atomic_memories_thread_first_seen_id"


def upgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_atomic_memories_thread_last_updated_id")
    op.execute(
        f"CREATE INDEX IF NOT EXISTS {INDEX_NAME} "
        "ON atomic_memories (thread_id, first_seen_at DESC, id DESC)"
    )


def downgrade() -> None:
    op.execute(f"DROP INDEX IF EXISTS {INDEX_NAME}")