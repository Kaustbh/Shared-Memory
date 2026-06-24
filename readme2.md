# Shared Memory Chrome Extension Architecture

## Overview

This project is a Chrome extension plus backend memory system that allows users to preserve and reuse context across different LLM chat applications.

The system is not just storing prompts. It is building a cross-LLM memory layer with:

1. Thread-level continuity
2. Automatic conversation capture
3. Manual memory extraction from selected text
4. Atomic memory blocks
5. Deduplication, merge, and update of existing memory
6. Reuse of memory blocks in any other LLM UI

The production goal is to separate responsibilities cleanly across capture, processing, storage, and retrieval.

## Core Architectural Principle

The most important processing rule in the system is:

`selected text -> thread-summary-grounded atomic memories -> compare with existing memories -> store/update/merge`

This means:

- raw selected text is never compared directly against stored memories
- selected text must first be interpreted in the context of the thread summary
- only after atomic memory candidates are created should they be compared to existing memories

## High-Level Layers

Use 4 logical layers:

1. Chrome Extension
2. Backend API
3. Async Workers
4. Storage and Retrieval Layer

## Layer Responsibilities

### Chrome Extension

The extension should remain thin and client-focused.

Responsibilities:

- authenticate the user
- let the user create or select a memory thread
- detect completed prompt/reply turns on supported LLM sites
- capture user-selected text manually
- send events to backend
- fetch memory blocks for insertion into another LLM chat
- show sync, failure, and retry status

The extension should not contain memory intelligence or long-term memory storage logic.

### Backend API

The backend is the system of coordination and source-of-truth entry point.

Responsibilities:

- authenticate and authorize requests
- receive captured turns and manual selections
- store raw records immediately
- enqueue processing jobs
- serve summaries and memory blocks back to the extension
- expose retrieval endpoints
- maintain idempotent writes

### Async Workers

Workers handle all expensive or retryable logic.

Responsibilities:

- update rolling thread summaries
- break selected text into atomic memories using thread context
- compare new atomic memory candidates against existing memories
- merge, update, or version memories
- generate embeddings
- repair failed processing jobs

### Storage and Retrieval Layer

Responsibilities:

- store users, threads, turns, summaries, and memories
- support semantic retrieval
- support structured memory payloads
- support auditability and version history

Recommended stack:

- PostgreSQL for relational data
- pgvector for embeddings
- Redis for queues and retries

## Core Product Flow

### 1. Thread Creation

The user opens the extension and creates a new memory thread.

A thread is the main scope for continuity and retrieval.

### 2. Thread Linking

The user links the current chat session, tab, or LLM page to the selected memory thread.

This gives the extension a scoped target for captured turns and later retrieval.

### 3. Automatic Conversation Capture

The extension watches supported LLM chat pages and captures:

- user prompt
- assistant reply
- timestamp
- source site
- source URL
- source conversation ID if available

Important rule:
the extension should only submit the interaction after the assistant response has completed.

### 4. Raw Turn Storage

The backend stores the captured prompt/reply pair as a raw `ChatTurn`.

Raw turns are preserved separately from summaries and memories.

### 5. Summary Update

A background worker incrementally updates the `ThreadSummary`.

The thread summary is a rolling contextual representation of the conversation history.

It should not be rebuilt from scratch every time if avoidable.

### 6. Manual Selection for Memory

At any time, the user can select text from a chat or any other supported page and choose to add it to the current memory thread.

The extension submits:

- selected text
- thread id
- source metadata

### 7. Contextual Atomic Memory Extraction

When selected text is submitted, the backend first loads:

- current thread summary
- optional nearby conversation context

The selected text is then interpreted in thread context and broken into one or more meaningful atomic memory candidates.

This is necessary because selected text may be incomplete, ambiguous, or only meaningful inside the thread.

### 8. Memory Comparison and Decision

Once atomic memory candidates are created, each candidate is compared against existing memories in the thread.

Each candidate must be classified as one of:

- `new_memory`
- `duplicate`
- `update_existing`
- `merge`
- `contradiction`
- `ignore`

This decision happens after extraction, not before.

### 9. Versioned Memory Write

Accepted memories are stored as `AtomicMemory` records.

If a memory updates or merges with an existing one, the system should write a new version instead of blindly overwriting.

### 10. Retrieval in Another LLM

When the user opens another LLM application, they can choose a thread and retrieve relevant memory blocks.

The extension then allows them to preview and insert those memories into the new chat.

## Why Raw Turns, Summaries, and Memories Must Stay Separate

These artifacts serve different purposes:

### Raw Turns

- source-of-truth interaction history
- audit and replay
- debugging and reprocessing

### Thread Summary

- rolling contextual state of the thread
- continuity layer
- grounding context for future memory extraction

### Atomic Memories

- durable reusable facts or structured context
- optimized for retrieval and reinsertion
- may outlive individual turns

These should never be collapsed into one storage concept.

## Role of the Thread Summary

The thread summary has two jobs:

1. maintain continuity across the thread
2. provide contextual grounding when selected text is broken into atomic memories

This is critical.

Without the summary, selected text can become low-quality memory because it is interpreted as isolated text.

With the summary, ambiguous selected text can be turned into meaningful memory about:

- architecture
- preferences
- constraints
- workflows
- technical decisions
- project context

## Atomic Memory Definition

Atomic memory does not mean "one short sentence."

Atomic memory means:

`one self-contained retrievable unit of meaning`

Examples of valid atomic memories:

- a user preference
- a project rule
- a workflow
- a file structure
- an API contract
- a database schema summary
- a technical constraint

Examples of invalid low-quality memories:

- vague statements
- filler acknowledgements
- one-line fragments that lose the original meaning
- isolated directory names without context

## Structured Memory Support

Not all memories should be plain text.

For structured content such as:

- file trees
- schemas
- workflows
- configs
- endpoint contracts

the system should store:

- `canonical_text` for human-readable meaning
- `embedding_text` for semantic retrieval
- `structured_payload_json` for machine-usable structure

This prevents important technical meaning from being lost during extraction.

## LLM Strategy

Do not use one model for everything.

Use separate logical model roles:

### Summarization Model

Used for:
- updating rolling thread summaries

Needs:
- low cost
- fast response
- stable structured output

### Memory Extraction Model

Used for:
- breaking selected text into atomic memory candidates using thread summary as context

Needs:
- stronger reasoning
- high precision
- structured JSON output
- ability to preserve structure

### Memory Merge / Conflict Model

Used for:
- classifying a candidate memory against existing memories

Needs:
- highest precision
- consistency
- structured output

### Embedding Model

Used for:
- semantic similarity
- retrieval
- candidate matching

Needs:
- dedicated embeddings capability

Model configuration should be role-based, not hardcoded by product name.

## Extension Design

Use Manifest V3.

Main parts:

1. background service worker
2. content scripts
3. popup or side panel
4. optional offscreen document if needed

### Content Script Responsibilities

- detect supported chat UIs
- observe DOM changes
- identify prompt/reply pairs
- detect response completion
- read selected text
- insert memory text into the composer

### Background Service Worker Responsibilities

- hold auth/session state
- communicate with backend
- maintain retry queue
- manage tab-to-thread mapping
- coordinate popup and content script messages

### Popup / Side Panel Responsibilities

- create/select thread
- show summary
- show retrieved memories
- trigger manual save
- show sync/failure/debug state

### Site Adapter Pattern

Use a dedicated adapter per LLM site.

Examples:

- `ChatGPTAdapter`
- `ClaudeAdapter`
- `GeminiAdapter`
- `PerplexityAdapter`
- `FallbackAdapter`

Each adapter should implement:

- can handle URL
- detect conversation id
- extract latest prompt
- extract latest reply
- detect response completion
- insert text into composer

Do not scatter selectors across the codebase.

## Response Completion Strategy

A response should be considered complete using layered heuristics:

1. observe DOM mutations in assistant reply container
2. debounce content changes
3. detect known UI state changes if available
4. hash reply content and wait until it stabilizes
5. store a temporary draft before marking complete

Rules:

- never finalize streaming content too early
- mark interrupted streams as partial
- dedupe duplicate captures
- recover from reloads when possible

## Storage Recommendation

Use:

- PostgreSQL as primary database
- pgvector for memory embeddings
- Redis for async jobs and retries

Use browser storage only for lightweight extension state such as:

- selected thread id
- auth/session reference
- pending upload queue
- tab-thread mapping
- UI preferences

The extension should never be the primary storage for the memory system.

## Observability and Debugging

Add observability from day one.

### Extension

- structured logs
- queued/sent/processed/failed event status
- debug panel
- correlation ids

### Backend

- request logs
- worker logs
- LLM metadata logs
- retry counts
- latency metrics
- schema validation failures
- merge decision audit trail

## Security and Privacy

Because the extension reads chat content, privacy is core to the product.

Requirements:

- minimal permissions
- explicit capture visibility
- per-site pause/disable
- manual-only mode support
- secure transport
- encrypted storage
- export/delete capabilities
- user-isolated data boundaries

## Most Important Decisions

1. Raw turns are stored separately from memories
2. Thread summary and atomic memories are separate artifacts
3. Thread summary is used as context for memory extraction
4. Selected text is broken into atomic memories before comparison
5. Atomic memory means one retrievable unit of meaning, not always one short sentence
6. Structured memories are first-class
7. Memory updates are versioned
8. PostgreSQL + pgvector is the source of truth
9. Every LLM output must be structured and schema-validated
10. The extension captures and presents; the backend owns memory intelligence