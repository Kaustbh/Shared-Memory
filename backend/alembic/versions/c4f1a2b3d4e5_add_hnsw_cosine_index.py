"""add HNSW cosine index for memory embeddings

Revision ID: c4f1a2b3d4e5
Revises: b0c8d21e7f5a
Create Date: 2026-09-18

"""
from typing import Sequence, Union

from alembic import op


revision: str = "c4f1a2b3d4e5"
down_revision: Union[str, None] = "b0c8d21e7f5a"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


INDEX_NAME = "ix_memory_embeddings_vector_hnsw_cosine"

def upgrade() -> None:
    # HNSW index creation is concurrent so production reads and writes remain available.
        op.execute(
            f"""
            CREATE INDEX IF NOT EXISTS {INDEX_NAME}
            ON memory_embeddings
            USING hnsw (vector vector_cosine_ops)
            WITH (m = 16, ef_construction = 64)
            """
        )


def downgrade() -> None:
        op.execute(f"DROP INDEX IF EXISTS {INDEX_NAME}")