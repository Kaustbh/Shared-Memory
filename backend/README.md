# Shared Memory AI

Shared Memory AI is a robust, privacy-first Chrome Extension and Backend system designed to seamlessly capture, summarize, and intelligently index your AI conversations (ChatGPT, Claude) and manual text selections into a searchable vector database.

It leverages local-first offline queuing, asynchronous Celery workers, local vector embeddings, and LLM-powered memory extraction to build an "Atomic Memory Graph" of everything you learn, code, or research.

---

## 🚀 Tech Stack

### Frontend (Chrome Extension)
* **Framework:** React + Vite
* **Styling:** TailwindCSS
* **Languages:** TypeScript
* **State/Storage:** Chrome Local Storage API (`browser.storage.local`)
* **Tracking:** DOM Observers for real-time chat capturing

### Backend (API & Workers)
* **Framework:** FastAPI (Python)
* **Database:** PostgreSQL (via Supabase) with `pgvector`
* **ORM:** SQLAlchemy + Alembic (Migrations)
* **Message Broker:** Redis
* **Task Queue:** Celery
* **AI & Machine Learning:** 
  * Gemini API (for semantic memory extraction and deduplication)
  * SentenceTransformers (`all-MiniLM-L6-v2`) running locally for vector embeddings

---

## 📂 Project Structure

```text
shared-memory/
├── backend/
│   ├── app/
│   │   ├── api/        # FastAPI routes (auth, capture, threads, memories)
│   │   ├── core/       # Configuration, Security, and JWT handling
│   │   ├── models/     # SQLAlchemy database schemas
│   │   ├── schemas/    # Pydantic validation models
│   │   ├── services/   # Business logic (Capture, Memory, LLM, Embeddings)
│   │   └── workers/    # Celery tasks (Background processing)
│   ├── alembic/        # Database migration files
│   └── .env            # Environment variables
├── extension/
│   ├── src/
│   │   ├── background/ # Service worker (Queue, API requests, Auth state)
│   │   ├── content/    # Content scripts (DOM Observer, text extraction)
│   │   ├── popup/      # React UI for the extension popup
│   │   └── shared/     # Shared types and browser polyfills
│   └── manifest.json   # Chrome Extension configuration
```

---

## 🧠 Architecture & Working Flow

The system is designed with a **"Capture Fast, Process Later"** philosophy to ensure the user's browser never freezes while waiting for heavy AI tasks.

### 1. The Extension Side (Frontend)
* **Capturing:** The extension uses a DOM Observer injected via content scripts (`content/index.ts`). It intelligently watches for AI streaming (via `[data-is-streaming]` or similar tags) and only captures the final user-prompt and AI-reply pair. It can also capture manual highlights (`window.getSelection()`).
* **The Local Queue:** When a user captures data, it is *not* immediately sent to the API if the network is unstable. It is pushed to an offline-first queue in Chrome's `local.storage`.
* **The Flush Cycle:** A background alarm wakes up every 60 seconds to flush the queue. It `POST`s the queued payloads to the FastAPI backend. If the API returns a success, the item is deleted from the browser. If it fails, the retry counter increments, and it remains safely stored.

### 2. The Backend Queue (FastAPI + Redis + Celery)
* **Ingestion (`CaptureService`):** FastAPI receives the text payload. It immediately saves the raw text to Postgres and performs a SHA-256 hash check to ignore recent duplicate captures. 
* **Dispatching:** It creates a `ProcessingJob`, pushes a tiny JSON message (containing just the Database IDs) to Redis, and instantly returns a `202 Accepted` to the extension.
* **Processing:** A Celery worker listens to Redis, grabs the ID, opens a Postgres connection, fetches the heavy text payload, and passes it to the `MemoryService`.

### 3. The Memory Extraction Flow (`MemoryService`)
For every piece of text captured (a "Manual Selection" or a "Chat Turn"):
1. **Context Loading:** The backend fetches a running `ThreadSummary` to give the AI context about the overarching conversation.
2. **Atomic Extraction:** The Gemini LLM is prompted to extract granular, standalone facts or concepts ("Atomic Memories") from the raw text.
3. **Vector Generation:** The local `SentenceTransformer` converts the text of each atomic memory into a 384-dimensional mathematical vector.
4. **Data Boundary Search (pgvector):** Using Application-Level Row-Level Security (RLS), the backend queries Postgres using Cosine Distance (`<=>`) to find similar existing memories *specifically filtered by the user's ID and Thread ID*.
5. **Decision Engine:** Gemini evaluates the new candidate memory against the existing similar memories and decides to:
   * `new_memory`: Insert it completely fresh.
   * `duplicate`: Discard it.
   * `update_existing`: Overwrite the old memory with newer/better data.
   * `merge`: Combine the text of the old and new memories.
6. **Storage:** The final `AtomicMemory` is upserted into Postgres alongside its `MemoryEmbedding` and a link to the original source text (`MemoryEvidence`).

---

## 🛡️ Security & Privacy

* **Application-Level Data Boundaries:** While Postgres RLS is not used natively (due to connection pooling limitations), the backend strictly enforces data boundaries at the application level. Every database query, specifically pgvector similarity searches, explicitly filters by `AtomicMemory.user_id == current_user.id`. Global vector searches are mathematically impossible.
* **Token Interceptors & Mutex:** The extension uses JWT Auth. If the short-lived access token expires, the extension traps the `401 Unauthorized` error, uses a mutex lock to fire a single `/auth/refresh` request, and transparently replays the failed request without bothering the user.
* **Database Locking:** To prevent concurrent Celery workers from overwriting memories in the same thread simultaneously, the backend utilizes Postgres `SELECT ... FOR UPDATE` row-level locks, serializing operations per-thread.

---

## ⚠️ Error Handling & Resilience

* **LLM Silencing:** Calls to the Gemini API are wrapped in `try/except` blocks to prevent random API timeouts from crashing the worker process, utilizing fallback defaults where appropriate.
* **Celery Retries:** If a severe failure occurs (e.g., database connection dropped), Celery relies on its `max_retries=3` directive to push the job back onto the Redis queue and try again later.
* **Context Invalidation:** Chrome aggressively kills content scripts when an extension updates. The content scripts feature `safeSendMessage` wrappers that trap `Extension context invalidated` errors, preventing UI crashes and prompting the user to simply refresh their tab.

---

## 🔌 Core API Endpoints

### Auth
* `POST /api/v1/auth/register` - Create user
* `POST /api/v1/auth/login` - Authenticate & get JWT tokens
* `POST /api/v1/auth/refresh` - Refresh access token

### Capture
* `POST /api/v1/capture/turns` - Ingest automated chat logs
* `POST /api/v1/capture/selections` - Ingest manual text highlights

### Memory & Threads
* `GET /api/v1/threads` - List all memory threads
* `POST /api/v1/memories/search` - Perform a semantic vector search across atomic memories


# Backend

FastAPI service for auth, thread storage, capture ingestion, retrieval, and Celery worker processing.

## Local setup

1. Create `backend/.env` from `.env.example`.
2. Install dependencies:

```bash
pip install -r backend/requirements.txt
```

3. Run the API:

```bash
uvicorn app.main:app --reload
```

4. Run the worker:

```bash
python.exe -m celery -A app.workers.celery_app.celery_app worker --loglevel=info --pool=solo
```

## Notes

- The vector dimension is `384` for `all-MiniLM-L6-v2`.
- Set `GEMINI_API_KEY` before enabling extraction and summarization.
- Use the Alembic migration in `backend/alembic/versions/0001_initial.py` as the starting schema.
- If your Supabase password contains special characters like `@`, percent-encode it in `DATABASE_URL` or let the app normalize it from the raw URL.
- `SECRET_KEY` must be a long random value, not the placeholder from `.env.example`.


2026-06-28 11:40:27,200 WARNING celery.backends.redis 
Setting ssl_cert_reqs=CERT_NONE when connecting to redis means that celery will not validate the identity of the redis broker when connecting. This leaves you vulnerable to man in the middle attacks.

2026-06-28 11:40:28,940 INFO app.services.capture_service chat_turn_queued
INFO:     127.0.0.1:53306 - "POST /api/v1/capture/turns HTTP/1.1" 202 Accepted


still it queued one event when i switched the chat tab, fix it properly, dont do any harcode, make it a standard fix, keep it simple, i only want to capture 