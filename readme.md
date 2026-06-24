# Shared Memory System Database Schema

## Overview

This schema is designed for a cross-LLM memory system where:

- raw chat turns are preserved
- thread summaries are updated incrementally
- manually selected text is broken into atomic memories using thread context
- extracted memories are compared against existing memories
- updates and merges are versioned instead of overwritten

Recommended database stack:

- PostgreSQL
- pgvector extension
- Redis for queues only

## Design Principles

1. Raw source records must be preserved
2. Summaries must be stored separately from raw turns
3. Atomic memories must be stored separately from summaries
4. Memory updates must be versioned
5. Embeddings must use semantic text, not raw JSON only
6. Structured memory must be supported with JSON payloads

## Tables

## `users`

Represents an authenticated account.

Fields:

- `id uuid primary key`
- `auth_provider varchar not null`
- `auth_provider_user_id varchar not null unique`
- `email varchar null`
- `plan varchar not null default 'free'`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

## `memory_threads`

Represents a user-created memory thread.

Fields:

- `id uuid primary key`
- `user_id uuid not null references users(id) on delete cascade`
- `title varchar not null`
- `description text null`
- `status varchar not null default 'active'`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

Indexes:

- `(user_id, updated_at desc)`

## `thread_source_links`

Maps a thread to a source chat instance or LLM session.

Fields:

- `id uuid primary key`
- `thread_id uuid not null references memory_threads(id) on delete cascade`
- `site_name varchar not null`
- `site_conversation_id varchar null`
- `source_url text null`
- `tab_session_fingerprint varchar null`
- `created_at timestamptz not null default now()`

Indexes:

- `(thread_id)`
- `(site_name, site_conversation_id)`

## `chat_turns`

Stores raw prompt/reply interactions captured from an LLM UI.

Fields:

- `id uuid primary key`
- `thread_id uuid not null references memory_threads(id) on delete cascade`
- `user_id uuid not null references users(id) on delete cascade`
- `source_site varchar not null`
- `source_url text null`
- `prompt_text text not null`
- `reply_text text not null`
- `prompt_hash varchar not null`
- `reply_hash varchar not null`
- `capture_method varchar not null`
- `is_partial boolean not null default false`
- `processing_status varchar not null default 'pending'`
- `captured_at timestamptz not null`
- `response_completed_at timestamptz null`
- `created_at timestamptz not null default now()`

Indexes:

- `(thread_id, created_at)`
- `(thread_id, prompt_hash, reply_hash)`

Notes:

- keep raw text exactly as captured
- do not normalize away code blocks or formatting here
- dedupe logic can use hashes plus time windows

## `thread_summaries`

Stores rolling summary versions for a thread.

Fields:

- `id uuid primary key`
- `thread_id uuid not null references memory_threads(id) on delete cascade`
- `summary_text text not null`
- `version int not null`
- `based_on_turn_cursor varchar null`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

Indexes:

- `(thread_id, version desc)`

Notes:

- newest version is the active summary
- previous summary versions can be retained for audit and repair

## `manual_selections`

Stores user-selected text submitted for memory extraction.

Fields:

- `id uuid primary key`
- `thread_id uuid not null references memory_threads(id) on delete cascade`
- `user_id uuid not null references users(id) on delete cascade`
- `source_site varchar null`
- `source_url text null`
- `selected_text text not null`
- `selection_hash varchar not null`
- `processing_status varchar not null default 'pending'`
- `created_at timestamptz not null default now()`

Indexes:

- `(thread_id, created_at)`
- `(selection_hash)`

Notes:

- selected text is raw input to extraction
- it is not directly compared to stored memory

## `atomic_memories`

Stores the current canonical version of a reusable memory block.

Fields:

- `id uuid primary key`
- `thread_id uuid not null references memory_threads(id) on delete cascade`
- `user_id uuid not null references users(id) on delete cascade`
- `memory_type varchar not null`
- `subtype varchar null`
- `title varchar not null`
- `canonical_text text not null`
- `embedding_text text not null`
- `structured_payload_json jsonb null`
- `normalized_text text not null`
- `confidence numeric(5,4) not null`
- `source_type varchar not null`
- `status varchar not null default 'active'`
- `importance_score numeric(5,4) not null default 0.5`
- `first_seen_at timestamptz not null`
- `last_updated_at timestamptz not null`
- `current_version int not null default 1`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

Indexes:

- `(thread_id, status)`
- `(thread_id, memory_type)`
- `gin (structured_payload_json)`

Notes:

- `canonical_text` is the display and audit form
- `embedding_text` is the semantic representation used for embeddings
- `structured_payload_json` is for structured technical memory like file trees or schemas
- `normalized_text` supports exact and fuzzy matching steps

## `atomic_memory_versions`

Stores immutable version history for each memory.

Fields:

- `id uuid primary key`
- `memory_id uuid not null references atomic_memories(id) on delete cascade`
- `version_number int not null`
- `canonical_text text not null`
- `embedding_text text not null`
- `structured_payload_json jsonb null`
- `change_type varchar not null`
- `created_at timestamptz not null default now()`

Constraints:

- unique `(memory_id, version_number)`

Notes:

- use for updates, merges, and conflict-preserving edits
- never blind overwrite memory without recording a new version

## `memory_evidence`

Stores evidence linking a memory to its source material.

Fields:

- `id uuid primary key`
- `memory_id uuid not null references atomic_memories(id) on delete cascade`
- `source_type varchar not null`
- `source_turn_id uuid null references chat_turns(id) on delete set null`
- `source_selection_id uuid null references manual_selections(id) on delete set null`
- `evidence_excerpt text null`
- `created_at timestamptz not null default now()`

Notes:

- helps trace why a memory exists
- useful for UI inspection and audit

## `memory_embeddings`

Stores vector embeddings for current memory records.

Fields:

- `id uuid primary key`
- `memory_id uuid not null unique references atomic_memories(id) on delete cascade`
- `embedding_model varchar not null`
- `vector vector(1536)`
- `updated_at timestamptz not null default now()`

Indexes:

- vector index using `ivfflat` or `hnsw` depending deployment choice

Notes:

- vector dimension should match your chosen embedding model
- embed `embedding_text`, not raw selected text and not raw JSON alone

## `processing_jobs`

Stores job execution state for observability and retries.

Fields:

- `id uuid primary key`
- `job_type varchar not null`
- `entity_type varchar not null`
- `entity_id uuid not null`
- `status varchar not null`
- `retry_count int not null default 0`
- `error_code varchar null`
- `error_message text null`
- `payload_snapshot jsonb null`
- `correlation_id uuid not null`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

Notes:

- supports traceability across API and workers
- should track extraction, summary, merge, and embedding jobs

## `audit_logs`

Stores important user and system actions.

Fields:

- `id uuid primary key`
- `user_id uuid not null references users(id) on delete cascade`
- `action varchar not null`
- `entity_type varchar not null`
- `entity_id uuid not null`
- `metadata_json jsonb null`
- `created_at timestamptz not null default now()`

## Recommended Enums or Controlled Values

These can be DB enums or validated strings in application code.

### `memory_threads.status`

- `active`
- `archived`

### `chat_turns.processing_status`

- `pending`
- `processing`
- `processed`
- `failed`

### `manual_selections.processing_status`

- `pending`
- `processing`
- `processed`
- `failed`

### `atomic_memories.status`

- `active`
- `archived`
- `conflicted`

### `atomic_memories.source_type`

- `manual`
- `chat_extracted`
- `merged`
- `updated`

### `atomic_memory_versions.change_type`

- `created`
- `updated`
- `merged`
- `conflicted`

### `processing_jobs.status`

- `queued`
- `running`
- `completed`
- `failed`

## Memory Type System

Recommended `memory_type` values:

- `preference`
- `identity`
- `project_context`
- `architecture`
- `file_structure`
- `api_contract`
- `database_schema`
- `workflow`
- `constraint`
- `tooling`
- `coding_convention`
- `domain_fact`
- `task_state`

## Retrieval Notes

Retrieval should primarily use:

- thread scope
- vector similarity on `embedding_text`
- recency
- importance score
- memory type filtering

The system can later support global or workspace-level memory, but thread scope should be the default starting point.

## Summary of Storage Strategy

### Store in PostgreSQL

- users
- threads
- source links
- raw turns
- summaries
- manual selections
- atomic memories
- memory versions
- evidence
- jobs
- audit logs

### Store in pgvector

- memory embeddings

### Store in Redis

- async queue state
- retries
- temporary caching only

### Store in Chrome Extension Storage

- selected thread id
- auth/session reference
- pending unsent event queue
- tab-thread temporary mapping
- UI preferences

Do not use extension storage as the primary memory database.