import ssl

from celery import Celery

from app.core.config import get_settings

settings = get_settings()

celery_app = Celery("shared_memory", broker=settings.redis_url, backend=None)

_ssl_conf = {"ssl_cert_reqs": ssl.CERT_NONE} if settings.redis_url.startswith("rediss://") else {}

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    control_queue_ttl=300,
     # 🟢 SLASH REDIS OVERHEAD PARAMETERS
    broker_transport_options={
        "polling_interval": 3.0, # 👈 Checks the queue every 3 seconds instead of every 0.1 seconds (Saves 90% Reads)
    },

    worker_prefetch_multiplier=1,   # ⚡ Concurrency control: Hand only 1 task at a time to a worker thread
    task_acks_late=True,            # 🔄 Late Acknowledgement: Re-queue task automatically if worker crashes midway
    task_reject_on_worker_lost=True,# 🚫 Reject task back to Redis if the child process dies unexpectedly

    worker_send_task_events=False,
    task_ignore_result=True,
    broker_connection_retry_on_startup=True,
    **({
        "broker_use_ssl": _ssl_conf,
        "redis_backend_use_ssl": _ssl_conf,
    } if _ssl_conf else {}),
)
celery_app.autodiscover_tasks(["app.workers.tasks"])

