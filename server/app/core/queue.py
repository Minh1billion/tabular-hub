import json
import logging

import redis
import redis.asyncio as aioredis

from app.core.config import settings

_client = redis.from_url(
    settings.REDIS_URL,
    decode_responses=True,
    socket_timeout=10,
    socket_connect_timeout=5,
    retry_on_timeout=True,
    health_check_interval=30,
)
_async_client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)

GROUP = "workers"

logger = logging.getLogger("app.core.queue")

def _marker_key(run_id: str) -> str:
    return f"run:enqueued:{run_id}"

def enqueue_run(run_id: str) -> str:
    message_id = _client.xadd(settings.RUN_QUEUE_STREAM, {"run_id": run_id})
    try:
        _client.set(_marker_key(run_id), "1", ex=settings.RUN_ENQUEUE_MARKER_TTL_SECONDS)
    except redis.RedisError:
        logger.warning("failed to set enqueue marker for run %s", run_id, exc_info=True)
    return message_id

def requeue_if_unmarked(run_id: str) -> bool:
    key = _marker_key(run_id)
    if not _client.set(key, "1", nx=True, ex=settings.RUN_ENQUEUE_MARKER_TTL_SECONDS):
        return False
    try:
        _client.xadd(settings.RUN_QUEUE_STREAM, {"run_id": run_id})
    except Exception:
        _client.delete(key)
        raise
    return True

def ensure_group() -> None:
    try:
        _client.xgroup_create(settings.RUN_QUEUE_STREAM, GROUP, id="0", mkstream=True)
    except redis.ResponseError as exc:
        if "BUSYGROUP" not in str(exc):
            raise

def read_tasks(consumer: str, count: int = 1, block_ms: int = 5000):
    response = _client.xreadgroup(GROUP, consumer, {settings.RUN_QUEUE_STREAM: ">"}, count=count, block=block_ms)
    return response[0][1] if response else []

def claim_idle_tasks(consumer: str, min_idle_ms: int, count: int = 1):
    _, claimed, _ = _client.xautoclaim(settings.RUN_QUEUE_STREAM, GROUP, consumer, min_idle_ms, "0", count=count)
    return claimed

def ack(message_id: str) -> None:
    _client.xack(settings.RUN_QUEUE_STREAM, GROUP, message_id)
    _client.xdel(settings.RUN_QUEUE_STREAM, message_id)

def publish_event(run_id: str, event: dict) -> None:
    _client.publish(f"run:{run_id}", json.dumps(event))

def publish_workspace_event(workspace_id, event: dict) -> None:
    _client.publish(f"collab:ws:{workspace_id}", json.dumps(event, default=str))

def request_cancel(run_id: str) -> None:
    _client.set(f"cancel:{run_id}", "1", ex=3600)

def is_cancel_requested(run_id: str) -> bool:
    return _client.exists(f"cancel:{run_id}") == 1

def clear_cancel(run_id: str) -> None:
    _client.delete(f"cancel:{run_id}")

async def subscribe_run_events(run_id: str):
    pubsub = _async_client.pubsub()
    await pubsub.subscribe(f"run:{run_id}")
    return pubsub