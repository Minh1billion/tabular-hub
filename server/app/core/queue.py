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
    """Redis key of the "already enqueued" marker for a run.

    Args:
        run_id (str): Run id.
    Returns:
        str: Key `run:enqueued:<run_id>`.
    """
    return f"run:enqueued:{run_id}"

def enqueue_run(run_id: str) -> str:
    """Add a run to the pending stream and mark it as enqueued.

    Args:
        run_id (str): Id of the run to execute.
    Returns:
        str: Redis stream message id. A failed marker write is only logged.
    """
    message_id = _client.xadd(settings.RUN_QUEUE_STREAM, {"run_id": run_id})
    try:
        _client.set(_marker_key(run_id), "1", ex=settings.RUN_ENQUEUE_MARKER_TTL_SECONDS)
    except redis.RedisError:
        logger.warning("failed to set enqueue marker for run %s", run_id, exc_info=True)
    return message_id

def requeue_if_unmarked(run_id: str) -> bool:
    """Re-enqueue a run only if its enqueue marker is missing (watchdog safety net).

    Args:
        run_id (str): Id of a run stuck in the queued state.
    Returns:
        bool: True if it was re-added; False if the marker exists. The marker is rolled back if XADD fails.
    """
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
    """Create the consumer group (and stream) if missing; safe to call on every worker start."""
    try:
        _client.xgroup_create(settings.RUN_QUEUE_STREAM, GROUP, id="0", mkstream=True)
    except redis.ResponseError as exc:
        if "BUSYGROUP" not in str(exc):
            raise

def read_tasks(consumer: str, count: int = 1, block_ms: int = 5000):
    # ">" requests only messages that were never delivered to any consumer in the group.
    """Block for new tasks assigned to this consumer.

    Args:
        consumer (str): Unique consumer name of this worker.
        count (int): Maximum messages to fetch.
        block_ms (int): Max time to wait for a message, in milliseconds.
    Returns:
        list[tuple[str, dict]]: `(message_id, fields)` pairs; empty on timeout.
    """
    response = _client.xreadgroup(GROUP, consumer, {settings.RUN_QUEUE_STREAM: ">"}, count=count, block=block_ms)
    return response[0][1] if response else []

def claim_idle_tasks(consumer: str, min_idle_ms: int, count: int = 1):
    # Start id "0" scans the pending list from the beginning.
    """Take over tasks left pending by other (likely dead) consumers.

    Args:
        consumer (str): Consumer that will own the claimed messages.
        min_idle_ms (int): Only claim messages idle at least this long, in milliseconds.
        count (int): Maximum messages to claim.
    Returns:
        list[tuple[str, dict]]: Claimed `(message_id, fields)` pairs.
    """
    _, claimed, _ = _client.xautoclaim(settings.RUN_QUEUE_STREAM, GROUP, consumer, min_idle_ms, "0", count=count)
    return claimed

def ack(message_id: str) -> None:
    """Acknowledge and remove a finished task from the stream.

    Args:
        message_id (str): Stream message id returned by `read_tasks`/`claim_idle_tasks`.
    """
    _client.xack(settings.RUN_QUEUE_STREAM, GROUP, message_id)
    # Entries are deleted after ack so the stream does not grow without bound.
    _client.xdel(settings.RUN_QUEUE_STREAM, message_id)

def publish_event(run_id: str, event: dict) -> None:
    """Broadcast a run progress event to live subscribers.

    Args:
        run_id (str): Run id; the channel is `run:<run_id>`.
        event (dict): JSON-serializable event payload.
    """
    _client.publish(f"run:{run_id}", json.dumps(event))

def publish_workspace_event(workspace_id, event: dict) -> None:
    """Broadcast a collaboration event to everyone connected to a workspace.

    Args:
        workspace_id (uuid.UUID | str): Workspace id; the channel is `collab:ws:<id>`.
        event (dict): Event payload; non-JSON values (UUID, datetime) are stringified.
    """
    _client.publish(f"collab:ws:{workspace_id}", json.dumps(event, default=str))

def request_cancel(run_id: str) -> None:
    """Flag a run as cancel-requested (expires after 1 hour).

    Args:
        run_id (str): Run to cancel.
    """
    _client.set(f"cancel:{run_id}", "1", ex=3600)

def is_cancel_requested(run_id: str) -> bool:
    """Check whether cancellation was requested.

    Args:
        run_id (str): Run id.
    Returns:
        bool: True if the cancel flag is set.
    """
    return _client.exists(f"cancel:{run_id}") == 1

def clear_cancel(run_id: str) -> None:
    """Remove the cancel flag.

    Args:
        run_id (str): Run id.
    """
    _client.delete(f"cancel:{run_id}")

async def subscribe_run_events(run_id: str):
    """Subscribe to a run's live events.

    Args:
        run_id (str): Run id.
    Returns:
        redis.asyncio.client.PubSub: Subscribed handle; the caller reads messages and closes it.
    """
    pubsub = _async_client.pubsub()
    await pubsub.subscribe(f"run:{run_id}")
    return pubsub