"""initial schema

Revision ID: 0001_initial
Revises:
Create Date: 2026-06-25
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from pgvector.sqlalchemy import Vector


revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")

    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("auth_provider", sa.String(length=32), nullable=False),
        sa.Column("auth_provider_user_id", sa.String(length=255), nullable=False, unique=True),
        sa.Column("email", sa.String(length=255), nullable=True, unique=True),
        sa.Column("password_hash", sa.String(length=255), nullable=True),
        sa.Column("plan", sa.String(length=32), nullable=False, server_default="free"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )

    op.create_table(
        "user_sessions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="cascade"), nullable=False),
        sa.Column("refresh_token_hash", sa.String(length=128), nullable=False),
        sa.Column("user_agent", sa.String(length=512), nullable=True),
        sa.Column("ip_address", sa.String(length=64), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )

    op.create_table(
        "memory_threads",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="cascade"), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="active"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_memory_threads_user_id_updated_at", "memory_threads", ["user_id", "updated_at"], unique=False)

    op.create_table(
        "thread_source_links",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("thread_id", sa.Uuid(), sa.ForeignKey("memory_threads.id", ondelete="cascade"), nullable=False),
        sa.Column("site_name", sa.String(length=64), nullable=False),
        sa.Column("site_conversation_id", sa.String(length=255), nullable=True),
        sa.Column("source_url", sa.Text(), nullable=True),
        sa.Column("tab_session_fingerprint", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_thread_source_links_thread_id", "thread_source_links", ["thread_id"], unique=False)
    op.create_index(
        "ix_thread_source_links_site_conversation_id",
        "thread_source_links",
        ["site_name", "site_conversation_id"],
        unique=False,
    )

    op.create_table(
        "chat_turns",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("thread_id", sa.Uuid(), sa.ForeignKey("memory_threads.id", ondelete="cascade"), nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="cascade"), nullable=False),
        sa.Column("source_site", sa.String(length=64), nullable=False),
        sa.Column("source_url", sa.Text(), nullable=True),
        sa.Column("prompt_text", sa.Text(), nullable=False),
        sa.Column("reply_text", sa.Text(), nullable=False),
        sa.Column("prompt_hash", sa.String(length=128), nullable=False),
        sa.Column("reply_hash", sa.String(length=128), nullable=False),
        sa.Column("capture_method", sa.String(length=64), nullable=False),
        sa.Column("is_partial", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("processing_status", sa.String(length=32), nullable=False, server_default="pending"),
        sa.Column("captured_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("response_completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_chat_turns_thread_created_at", "chat_turns", ["thread_id", "created_at"], unique=False)
    op.create_index("ix_chat_turns_thread_prompt_reply", "chat_turns", ["thread_id", "prompt_hash", "reply_hash"], unique=False)

    op.create_table(
        "thread_summaries",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("thread_id", sa.Uuid(), sa.ForeignKey("memory_threads.id", ondelete="cascade"), nullable=False),
        sa.Column("summary_text", sa.Text(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("based_on_turn_cursor", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_unique_constraint("uq_thread_summaries_thread_version", "thread_summaries", ["thread_id", "version"])
    op.create_index("ix_thread_summaries_thread_version", "thread_summaries", ["thread_id", "version"], unique=False)

    op.create_table(
        "manual_selections",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("thread_id", sa.Uuid(), sa.ForeignKey("memory_threads.id", ondelete="cascade"), nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="cascade"), nullable=False),
        sa.Column("source_site", sa.String(length=64), nullable=True),
        sa.Column("source_url", sa.Text(), nullable=True),
        sa.Column("selected_text", sa.Text(), nullable=False),
        sa.Column("selection_hash", sa.String(length=128), nullable=False),
        sa.Column("processing_status", sa.String(length=32), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_manual_selections_thread_created_at", "manual_selections", ["thread_id", "created_at"], unique=False)
    op.create_index("ix_manual_selections_selection_hash", "manual_selections", ["selection_hash"], unique=False)

    op.create_table(
        "atomic_memories",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("thread_id", sa.Uuid(), sa.ForeignKey("memory_threads.id", ondelete="cascade"), nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="cascade"), nullable=False),
        sa.Column("memory_type", sa.String(length=64), nullable=False),
        sa.Column("subtype", sa.String(length=64), nullable=True),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("canonical_text", sa.Text(), nullable=False),
        sa.Column("embedding_text", sa.Text(), nullable=False),
        sa.Column("structured_payload_json", JSONB, nullable=True),
        sa.Column("normalized_text", sa.Text(), nullable=False),
        sa.Column("confidence", sa.Numeric(5, 4), nullable=False),
        sa.Column("source_type", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="active"),
        sa.Column("importance_score", sa.Numeric(5, 4), nullable=False, server_default="0.5"),
        sa.Column("first_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("current_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_atomic_memories_thread_status", "atomic_memories", ["thread_id", "status"], unique=False)
    op.create_index("ix_atomic_memories_thread_type", "atomic_memories", ["thread_id", "memory_type"], unique=False)
    op.create_index("ix_atomic_memories_thread_last_updated", "atomic_memories", ["thread_id", "last_updated_at"], unique=False)
    op.create_index(
        "ix_atomic_memories_structured_payload_json",
        "atomic_memories",
        ["structured_payload_json"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"structured_payload_json": "jsonb_path_ops"},
    )

    op.create_table(
        "atomic_memory_versions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("memory_id", sa.Uuid(), sa.ForeignKey("atomic_memories.id", ondelete="cascade"), nullable=False),
        sa.Column("version_number", sa.Integer(), nullable=False),
        sa.Column("canonical_text", sa.Text(), nullable=False),
        sa.Column("embedding_text", sa.Text(), nullable=False),
        sa.Column("structured_payload_json", JSONB, nullable=True),
        sa.Column("change_type", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_unique_constraint("uq_atomic_memory_versions_memory_version", "atomic_memory_versions", ["memory_id", "version_number"])

    op.create_table(
        "memory_evidence",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("memory_id", sa.Uuid(), sa.ForeignKey("atomic_memories.id", ondelete="cascade"), nullable=False),
        sa.Column("source_type", sa.String(length=32), nullable=False),
        sa.Column("source_turn_id", sa.Uuid(), sa.ForeignKey("chat_turns.id", ondelete="set null"), nullable=True),
        sa.Column("source_selection_id", sa.Uuid(), sa.ForeignKey("manual_selections.id", ondelete="set null"), nullable=True),
        sa.Column("evidence_excerpt", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_memory_evidence_memory_id", "memory_evidence", ["memory_id"], unique=False)

    op.create_table(
        "memory_embeddings",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("memory_id", sa.Uuid(), sa.ForeignKey("atomic_memories.id", ondelete="cascade"), nullable=False, unique=True),
        sa.Column("embedding_model", sa.String(length=128), nullable=False),
        sa.Column("vector", Vector(384), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )

    op.create_table(
        "processing_jobs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("job_type", sa.String(length=64), nullable=False),
        sa.Column("entity_type", sa.String(length=64), nullable=False),
        sa.Column("entity_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("retry_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("payload_snapshot", sa.JSON(), nullable=True),
        sa.Column("correlation_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="cascade"), nullable=False),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("entity_type", sa.String(length=64), nullable=False),
        sa.Column("entity_id", sa.Uuid(), nullable=False),
        sa.Column("metadata_json", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("audit_logs")
    op.drop_table("processing_jobs")
    op.drop_table("memory_embeddings")
    op.drop_table("memory_evidence")
    op.drop_table("atomic_memory_versions")
    op.drop_index("ix_atomic_memories_thread_last_updated", table_name="atomic_memories")
    op.drop_index("ix_atomic_memories_thread_type", table_name="atomic_memories")
    op.drop_index("ix_atomic_memories_thread_status", table_name="atomic_memories")
    op.drop_table("atomic_memories")
    op.drop_table("manual_selections")
    op.drop_table("thread_summaries")
    op.drop_table("chat_turns")
    op.drop_table("thread_source_links")
    op.drop_index("ix_memory_threads_user_id_updated_at", table_name="memory_threads")
    op.drop_table("memory_threads")
    op.drop_table("user_sessions")
    op.drop_table("users")
