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
uvicorn --app-dir backend app.main:app --reload
```

4. Run the worker:

```bash
celery -A app.workers.celery_app.celery_app worker --loglevel=info --workdir backend
```
```bash
python.exe -m celery -A app.workers.celery_app.celery_app worker --loglevel=info --pool=solo
```

## Notes

- The vector dimension is `384` for `all-MiniLM-L6-v2`.
- Set `GEMINI_API_KEY` before enabling extraction and summarization.
- Use the Alembic migration in `backend/alembic/versions/0001_initial.py` as the starting schema.
- If your Supabase password contains special characters like `@`, percent-encode it in `DATABASE_URL` or let the app normalize it from the raw URL.
- `SECRET_KEY` must be a long random value, not the placeholder from `.env.example`.
