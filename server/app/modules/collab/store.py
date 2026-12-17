import json
import uuid
from typing import Any, Callable

import redis.asyncio as aioredis

from app.core.config import settings

_client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)

# Atomic acquire. KEYS: lock key, workspace lock index. ARGV: owner, TTL. Returns {1,owner} acquired, {2,owner}
# re-acquired by the same owner (TTL refreshed), {0,holder} held by someone else.
_ACQUIRE = _client.register_script(
    """
    local ok = redis.call('SET', KEYS[1], ARGV[1], 'NX', 'EX', ARGV[2])
    if ok then
        redis.call('SADD', KEYS[2], KEYS[1])
        redis.call('EXPIRE', KEYS[2], 86400)
        return {1, ARGV[1]}
    end
    local current = redis.call('GET', KEYS[1])
    if current == ARGV[1] then
        redis.call('EXPIRE', KEYS[1], ARGV[2])
        return {2, current}
    end
    return {0, current}
    """
)

# Extend the TTL only if the caller still owns the lock; returns 1 or 0.
_RENEW = _client.register_script(
    """
    if redis.call('GET', KEYS[1]) == ARGV[1] then
        redis.call('EXPIRE', KEYS[1], ARGV[2])
        return 1
    end
    return 0
    """
)

# Delete the lock only if the caller owns it. If the key already expired, just drop its index entry. Returns 1
# if released.
_RELEASE = _client.register_script(
    """
    local current = redis.call('GET', KEYS[1])
    if current == ARGV[1] then
        redis.call('DEL', KEYS[1])
        redis.call('SREM', KEYS[2], KEYS[1])
        return 1
    end
    if not current then
        redis.call('SREM', KEYS[2], KEYS[1])
    end
    return 0
    """
)

def client() -> aioredis.Redis:
    """Get the shared async Redis client.

    Returns:
        redis.asyncio.Redis: Client used for presence, locks and pub/sub.
    """
    return _client

def channel(workspace_id: uuid.UUID | str) -> str:
    """Name the pub/sub channel of a workspace (same one `core.queue.publish_workspace_event` uses).

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
    Returns:
        str: `collab:ws:<workspace_id>`.
    """
    return f"collab:ws:{workspace_id}"

def _presence_key(workspace_id: uuid.UUID | str, user_id: str) -> str:
    """Redis key holding one user's presence record.

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
        user_id (str): User id.
    Returns:
        str: `collab:presence:<workspace_id>:<user_id>`.
    """
    return f"collab:presence:{workspace_id}:{user_id}"

def _lock_prefix(workspace_id: uuid.UUID | str) -> str:
    """Common prefix of all lock keys in a workspace.

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
    Returns:
        str: `collab:lock:<workspace_id>:`.
    """
    return f"collab:lock:{workspace_id}:"

def _lock_key(workspace_id: uuid.UUID | str, kind: str, element_id: str) -> str:
    """Redis key of one element lock.

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
        kind (str): `node` or `edge`.
        element_id (str): Element id on the canvas.
    Returns:
        str: `<lock prefix><kind>:<element_id>`.
    """
    return f"{_lock_prefix(workspace_id)}{kind}:{element_id}"

def _lock_index(workspace_id: uuid.UUID | str) -> str:
    """Redis set listing the lock keys of a workspace (avoids scanning).

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
    Returns:
        str: `collab:lockidx:<workspace_id>`.
    """
    return f"collab:lockidx:{workspace_id}"

def _owner_value(user_id: str, conn_id: str) -> str:
    """Encode a lock owner.

    Args:
        user_id (str): User holding the lock.
        conn_id (str): Specific connection (tab) holding it.
    Returns:
        str: `<user_id>:<conn_id>`, the value stored in the lock key.
    """
    return f"{user_id}:{conn_id}"

def _parse_lock(workspace_id: uuid.UUID | str, key: str, value: str) -> dict[str, str]:
    """Decode a lock key/value pair read from Redis.

    Args:
        workspace_id (uuid.UUID | str): Workspace id (used to strip the key prefix).
        key (str): Lock key.
        value (str): Owner value `<user_id>:<conn_id>`.
    Returns:
        dict[str, str]: `{kind, id, user_id, conn_id}`.
    """
    kind, element_id = key[len(_lock_prefix(workspace_id)):].split(":", 1)
    user_id, conn_id = value.split(":", 1)
    return {"kind": kind, "id": element_id, "user_id": user_id, "conn_id": conn_id}

async def publish(workspace_id: uuid.UUID | str, event: dict[str, Any]) -> None:
    """Broadcast an event to every server process serving the workspace.

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
        event (dict): Event payload; non-JSON values are stringified.
    """
    await _client.publish(channel(workspace_id), json.dumps(event, default=str))

async def presence_touch(workspace_id: uuid.UUID | str, user: dict[str, Any]) -> bool:
    """Mark a user as online (or refresh their TTL).

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
        user (dict): User info with an `id`; stored as the presence record.
    Returns:
        bool: True if the user was not already present (i.e. just joined).
    """
    previous = await _client.set(
        _presence_key(workspace_id, user["id"]),
        json.dumps(user),
        ex=settings.COLLAB_PRESENCE_TTL_SECONDS,
        # SET ... GET returns the previous value, so None means the user was not online before.
        get=True,
    )
    return previous is None

async def presence_remove(workspace_id: uuid.UUID | str, user_id: str) -> bool:
    """Remove a user's presence record.

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
        user_id (str): User id.
    Returns:
        bool: True if a record existed.
    """
    return await _client.delete(_presence_key(workspace_id, user_id)) > 0

async def presence_list(workspace_id: uuid.UUID | str) -> list[dict[str, Any]]:
    # SCAN instead of KEYS so a large keyspace does not block Redis.
    """List users currently online in a workspace.

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
    Returns:
        list[dict]: Presence records sorted by user id.
    """
    keys = [key async for key in _client.scan_iter(match=f"collab:presence:{workspace_id}:*", count=200)]
    if not keys:
        return []
    values = await _client.mget(keys)
    users = [json.loads(value) for value in values if value]
    return sorted(users, key=lambda user: user["id"])

async def lock_acquire(
    workspace_id: uuid.UUID | str, kind: str, element_id: str, user_id: str, conn_id: str
) -> tuple[str, dict[str, str]]:
    """Try to lock a canvas element for editing.

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
        kind (str): `node` or `edge`.
        element_id (str): Element id.
        user_id (str): Requesting user.
        conn_id (str): Requesting connection.
    Returns:
        tuple[str, dict]: Outcome (`acquired`, `renewed` if already ours, or `denied`) and the holder
        info `{kind, id, user_id, conn_id}` (the current holder when denied).
    """
    status, value = await _ACQUIRE(
        keys=[_lock_key(workspace_id, kind, element_id), _lock_index(workspace_id)],
        args=[_owner_value(user_id, conn_id), settings.COLLAB_LOCK_TTL_SECONDS],
    )
    holder = {"kind": kind, "id": element_id, **dict(zip(("user_id", "conn_id"), value.split(":", 1)))}
    return {1: "acquired", 2: "renewed", 0: "denied"}[int(status)], holder

async def lock_renew(workspace_id: uuid.UUID | str, kind: str, element_id: str, user_id: str, conn_id: str) -> bool:
    """Extend the TTL of a lock the caller still owns.

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
        kind (str): `node` or `edge`.
        element_id (str): Element id.
        user_id (str): Owner user.
        conn_id (str): Owner connection.
    Returns:
        bool: True if renewed; False if the lock expired or belongs to someone else.
    """
    renewed = await _RENEW(
        keys=[_lock_key(workspace_id, kind, element_id)],
        args=[_owner_value(user_id, conn_id), settings.COLLAB_LOCK_TTL_SECONDS],
    )
    return int(renewed) == 1

async def lock_release(workspace_id: uuid.UUID | str, kind: str, element_id: str, user_id: str, conn_id: str) -> bool:
    """Release a lock if the caller owns it.

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
        kind (str): `node` or `edge`.
        element_id (str): Element id.
        user_id (str): Owner user.
        conn_id (str): Owner connection.
    Returns:
        bool: True if the lock was released.
    """
    released = await _RELEASE(
        keys=[_lock_key(workspace_id, kind, element_id), _lock_index(workspace_id)],
        args=[_owner_value(user_id, conn_id)],
    )
    return int(released) == 1

async def locks_list(workspace_id: uuid.UUID | str) -> list[dict[str, str]]:
    """List active locks in a workspace and drop index entries of expired ones.

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
    Returns:
        list[dict[str, str]]: Locks as `{kind, id, user_id, conn_id}`.
    """
    keys = sorted(await _client.smembers(_lock_index(workspace_id)))
    if not keys:
        return []
    values = await _client.mget(keys)
    locks: list[dict[str, str]] = []
    stale: list[str] = []
    for key, value in zip(keys, values):
        if value:
            locks.append(_parse_lock(workspace_id, key, value))
        else:
            stale.append(key)
    if stale:
        await _client.srem(_lock_index(workspace_id), *stale)
    return locks

async def locks_by_element(workspace_id: uuid.UUID | str) -> dict[tuple[str, str], str]:
    """Map locked elements to their holder (used to reject saves that touch locked elements).

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
    Returns:
        dict[tuple[str, str], str]: `(kind, element_id)` -> holder user id.
    """
    return {(lock["kind"], lock["id"]): lock["user_id"] for lock in await locks_list(workspace_id)}

async def locks_release_where(
    workspace_id: uuid.UUID | str, predicate: Callable[[dict[str, str]], bool]
) -> list[dict[str, str]]:
    """Release every lock matching a condition (disconnects, evictions).

    Args:
        workspace_id (uuid.UUID | str): Workspace id.
        predicate (Callable[[dict], bool]): Receives a lock dict, returns True to release it.
    Returns:
        list[dict[str, str]]: Locks that were actually released.
    """
    released: list[dict[str, str]] = []
    for lock in await locks_list(workspace_id):
        if not predicate(lock):
            continue
        if await lock_release(workspace_id, lock["kind"], lock["id"], lock["user_id"], lock["conn_id"]):
            released.append(lock)
    return released
