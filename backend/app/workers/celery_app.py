import ssl

from celery import Celery

from app.core.config import get_settings

settings = get_settings()

celery_app = Celery("shared_memory", broker=settings.redis_url, backend=settings.redis_url)

_ssl_conf = {"ssl_cert_reqs": ssl.CERT_NONE} if settings.redis_url.startswith("rediss://") else {}

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    broker_connection_retry_on_startup=True,
    **({
        "broker_use_ssl": _ssl_conf,
        "redis_backend_use_ssl": _ssl_conf,
    } if _ssl_conf else {}),
)
celery_app.autodiscover_tasks(["app.workers.tasks"])

