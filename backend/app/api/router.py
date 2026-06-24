from fastapi import APIRouter

from app.api.routes.auth import router as auth_router
from app.api.routes.capture import router as capture_router
from app.api.routes.health import router as health_router
from app.api.routes.jobs import router as jobs_router
from app.api.routes.memories import router as memories_router
from app.api.routes.threads import router as threads_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(auth_router)
api_router.include_router(threads_router)
api_router.include_router(capture_router)
api_router.include_router(memories_router)
api_router.include_router(jobs_router)
