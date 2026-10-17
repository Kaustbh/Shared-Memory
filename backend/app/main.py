from uuid import uuid4
import logging

import sentry_sdk
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.api.router import api_router
from app.core.config import get_settings
from app.core.logging import configure_logging

# 1. Initialize System Configurations and Logs
settings = get_settings()
configure_logging(settings.debug)
logger = logging.getLogger(__name__)

# Initialize Monitoring Infrastructure
if settings.sentry_dsn:
    sentry_sdk.init(
        dsn=settings.sentry_dsn, 
        traces_sample_rate=0.1, 
        profiles_sample_rate=0.1
    )

# 2. Enforce Strict Production Environment Scoping for Docs
IS_PRODUCTION = settings.environment.lower() == "production"

app = FastAPI(
    title=settings.app_name, 
    debug=settings.debug,
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json"
)


# 3. Add Security Layer: CORS Controls
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.default_cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Authorization", "Content-Type", "X-Correlation-ID"],
)

# 4. Class-Based Tracing Token Middleware
class CorrelationIDMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        correlation_id = request.headers.get("x-correlation-id") or str(uuid4())
        
        # Stash correlation ID in request state so exception handlers can read it
        request.state.correlation_id = correlation_id
        
        response = await call_next(request)
        response.headers["x-correlation-id"] = correlation_id
        return response

app.add_middleware(CorrelationIDMiddleware)


# 5. Global Exception Handler Safety Net
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """
    Catches all raw, unhandled internal errors before they exit the API gateway.
    """
    # Safely retrieve the correlation token from state fallback to header/new uuid
    correlation_id = getattr(request.state, "correlation_id", "unknown")
    
    # Write complete stack trace securely to internal server logs
    logger.critical(
        f"Unhandled application breakdown! Trace ID: {correlation_id} | Path: {request.url.path} | Error: {str(exc)}", 
        exc_info=True
    )
    
    # Return zero systemic architectural details to the public
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "detail": "An internal server error occurred. Please try again later.",
            "trace_id": correlation_id
        }
    )


# 6. Route Inclusions
app.include_router(api_router, prefix=settings.api_prefix)

@app.get("/", include_in_schema=False)
def root() -> dict[str, str]:
    return {"name": settings.app_name, "environment": settings.environment}

# 7. Dedicated Cloud Load-Balancer Infrastructure Ping
@app.get("/health", include_in_schema=False)
def health_check() -> dict[str, str]:
    return {"status": "healthy"}
