import asyncio
import json
import logging
import uuid
from typing import Any

from fastapi import WebSocket
from pydantic import ValidationError

from app.core.config import settings
from app.modules.collab import store
from app.modules.collab.schemas import LockRenew, LockTarget

logger = logging.getLogger(__name__)

# Application-defined WebSocket close code (4000-4999 range): the client lost access to the workspace.
CLOSE_REMOVED = 4403

class Connection:
    """One WebSocket client in a workspace room: its identity, edit permission and the locks it holds."""
    def __init__(self, websocket: WebSocket, workspace_id: uuid.UUID, user: dict[str, Any], can_edit: bool = True):
        """Args:
            websocket (WebSocket): Accepted socket of this client.
            workspace_id (uuid.UUID): Workspace the client joined.
            user (dict[str, Any]): Public user info (`id`, `email`, `display_name`, `avatar_url`).
            can_edit (bool): False for view-only members; they cannot take locks.
        """
        self.id = uuid.uuid4().hex
        self.websocket = websocket
        self.workspace_id = workspace_id
        self.user = user
        self.can_edit = can_edit
        self.jti: str | None = None
        self.held: set[tuple[str, str]] = set()
        self.closed = False
        self._send_lock = asyncio.Lock()

    async def send(self, message: dict[str, Any] | str) -> None:
        """Send a message to the client; never raises (a failure just marks the connection closed).

        Args:
            message (dict[str, Any] | str): Dict to JSON-encode, or an already-serialized string to forward as is.
        """
        if self.closed:
            return
        payload = message if isinstance(message, str) else json.dumps(message, default=str)
        try:
            async with self._send_lock:
                await self.websocket.send_text(payload)
        except Exception:
            self.closed = True

    async def close(self, code: int, reason: str = "") -> None:
        """Close the socket once; later calls and close errors are ignored.

        Args:
            code (int): WebSocket close code.
            reason (str): Short reason sent to the client.
        """
        if self.closed:
            return
        self.closed = True
        try:
            await self.websocket.close(code=code, reason=reason)
        except Exception:
            pass

class Room:
    """In-process state of one workspace: its local connections, Redis subscription and background tasks."""
    def __init__(self, workspace_id: uuid.UUID):
        """Args:
            workspace_id (uuid.UUID): Workspace this room serves.
        """
        self.workspace_id = workspace_id
        self.connections: dict[str, Connection] = {}
        self.snapshot: str | None = None
        self.tasks: list[asyncio.Task] = []
        self.pubsub = None

    def user_connections(self, user_id: str) -> list[Connection]:
        """Find all connections of one user (e.g. several browser tabs).

        Args:
            user_id (str): User id.
        Returns:
            list[Connection]: Matching connections in this room.
        """
        return [conn for conn in self.connections.values() if conn.user["id"] == user_id]

class Hub:
    """Manages one room per workspace on this process; cross-process fan-out goes through Redis pub/sub."""
    def __init__(self) -> None:
        """Create an empty hub; `_guard` serializes room creation and removal."""
        self._rooms: dict[str, Room] = {}
        self._guard = asyncio.Lock()

    async def join(self, conn: Connection) -> None:
        """Add a connection to its room, creating the room and its background tasks on first use.

        Args:
            conn (Connection): Connection that was accepted and authorized.
        """
        key = str(conn.workspace_id)
        async with self._guard:
            room = self._rooms.get(key)
            if room is None:
                room = Room(conn.workspace_id)
                room.pubsub = store.client().pubsub()
                await room.pubsub.subscribe(store.channel(conn.workspace_id))
                # Two loops per room: _forward relays Redis events to sockets, _reconcile resyncs state periodically.
                room.tasks = [
                    asyncio.create_task(self._forward(room)),
                    asyncio.create_task(self._reconcile(room)),
                ]
                self._rooms[key] = room
            room.connections[conn.id] = conn

        if await store.presence_touch(conn.workspace_id, conn.user):
            await store.publish(conn.workspace_id, {"type": "presence.joined", "user": conn.user})

    async def leave(self, conn: Connection) -> None:
        """Remove a connection: release its locks, end presence if it was the user's last tab, drop an empty room.

        Args:
            conn (Connection): Connection that disconnected.
        """
        key = str(conn.workspace_id)
        user_id = conn.user["id"]

        async with self._guard:
            room = self._rooms.get(key)
            if room is not None:
                room.connections.pop(conn.id, None)
            # A user may have other tabs open; presence only ends with their last connection.
            still_here = room is not None and bool(room.user_connections(user_id))
            empty = room is not None and not room.connections
            if empty:
                self._rooms.pop(key, None)

        try:
            released = await store.locks_release_where(conn.workspace_id, lambda lock: lock["conn_id"] == conn.id)
            for lock in released:
                await store.publish(conn.workspace_id, {"type": "lock.released", **lock, "reason": "disconnected"})
            if not still_here and await store.presence_remove(conn.workspace_id, user_id):
                await store.publish(conn.workspace_id, {"type": "presence.left", "user_id": user_id})
        except Exception:
            logger.exception("collab cleanup failed for connection %s", conn.id)

        if empty and room is not None:
            await self._shutdown(room)

    async def _shutdown(self, room: Room) -> None:
        """Stop a room's background tasks and close its Redis subscription.

        Args:
            room (Room): Room that has no connections left.
        """
        for task in room.tasks:
            task.cancel()
        await asyncio.gather(*room.tasks, return_exceptions=True)
        try:
            await room.pubsub.unsubscribe(store.channel(room.workspace_id))
            await room.pubsub.aclose()
        except Exception:
            logger.exception("collab pubsub shutdown failed")

    async def _forward(self, room: Room) -> None:
        """Relay Redis events to the room's sockets; `member.removed` kicks that user's connections instead.

        Args:
            room (Room): Room whose pub/sub subscription is read until cancelled.
        """
        try:
            async for message in room.pubsub.listen():
                if message.get("type") != "message":
                    continue
                raw = message["data"]
                try:
                    event = json.loads(raw)
                except ValueError:
                    continue
                if event.get("type") == "member.removed":
                    for conn in room.user_connections(str(event.get("user_id"))):
                        await conn.send({"type": "kicked", "reason": "removed"})
                        await conn.close(CLOSE_REMOVED, "removed")
                    continue
                await asyncio.gather(*(conn.send(raw) for conn in list(room.connections.values())))
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("collab forward loop crashed")

    async def _reconcile(self, room: Room) -> None:
        """Periodically push a full `sync` of presence and locks if it changed since the last push.

        Args:
            room (Room): Room to keep in sync until cancelled.
        """
        try:
            while True:
                # Key expiry (locks, presence) emits no pub/sub event, so polling is how clients learn about it.
                await asyncio.sleep(settings.COLLAB_SYNC_INTERVAL_SECONDS)
                try:
                    state = await self.state(room.workspace_id)
                except Exception:
                    logger.exception("collab reconcile failed")
                    continue
                serialized = json.dumps(state, sort_keys=True)
                if serialized == room.snapshot:
                    continue
                room.snapshot = serialized
                message = json.dumps({"type": "sync", **state})
                await asyncio.gather(*(conn.send(message) for conn in list(room.connections.values())))
        except asyncio.CancelledError:
            raise

    async def state(self, workspace_id: uuid.UUID) -> dict[str, Any]:
        """Read the current presence and lock state of a workspace.

        Args:
            workspace_id (uuid.UUID): Workspace id.
        Returns:
            dict[str, Any]: `{"users": list, "locks": list}`.
        """
        users, locks = await asyncio.gather(store.presence_list(workspace_id), store.locks_list(workspace_id))
        return {"users": users, "locks": locks}

    async def heartbeat(self, conn: Connection) -> None:
        """Handle a client heartbeat: refresh presence and answer with `pong`.

        Args:
            conn (Connection): Connection that sent the heartbeat.
        """
        if await store.presence_touch(conn.workspace_id, conn.user):
            await store.publish(conn.workspace_id, {"type": "presence.joined", "user": conn.user})
        await conn.send({"type": "pong"})

    async def acquire(self, conn: Connection, target: LockTarget) -> None:
        """Try to lock an element for the connection; replies `lock.denied` or broadcasts `lock.acquired`.

        Args:
            conn (Connection): Requesting connection.
            target (LockTarget): Element (kind and id) to lock.
        """
        if not conn.can_edit:
            await conn.send({"type": "lock.denied", "kind": target.kind, "id": target.id, "reason": "readonly"})
            return
        element = (target.kind, target.id)
        if element not in conn.held and len(conn.held) >= settings.COLLAB_MAX_LOCKS_PER_CONNECTION:
            await conn.send({"type": "lock.denied", "kind": target.kind, "id": target.id, "reason": "limit"})
            return
        outcome, holder = await store.lock_acquire(
            conn.workspace_id, target.kind, target.id, conn.user["id"], conn.id
        )
        if outcome == "denied":
            await conn.send({"type": "lock.denied", "reason": "locked", **holder})
            return
        conn.held.add(element)
        if outcome == "acquired":
            await store.publish(conn.workspace_id, {"type": "lock.acquired", **holder})

    async def release(self, conn: Connection, target: LockTarget) -> None:
        """Release a lock held by the connection and broadcast `lock.released`.

        Args:
            conn (Connection): Connection that holds the lock.
            target (LockTarget): Element to release.
        """
        element = (target.kind, target.id)
        conn.held.discard(element)
        if await store.lock_release(conn.workspace_id, target.kind, target.id, conn.user["id"], conn.id):
            await store.publish(
                conn.workspace_id,
                {
                    "type": "lock.released",
                    "kind": target.kind,
                    "id": target.id,
                    "user_id": conn.user["id"],
                    "conn_id": conn.id,
                    "reason": "released",
                },
            )

    async def renew(self, conn: Connection, renew: LockRenew) -> None:
        """Extend the TTL of the connection's locks; tells the client about any it has lost.

        Args:
            conn (Connection): Connection renewing its locks.
            renew (LockRenew): Specific items to renew, or all held locks if `items` is None.
        """
        targets = [(item.kind, item.id) for item in renew.items] if renew.items is not None else list(conn.held)
        for kind, element_id in targets:
            if (kind, element_id) not in conn.held:
                continue
            if not await store.lock_renew(conn.workspace_id, kind, element_id, conn.user["id"], conn.id):
                conn.held.discard((kind, element_id))
                await conn.send({"type": "lock.lost", "kind": kind, "id": element_id})

    async def handle(self, conn: Connection, raw: str) -> None:
        """Dispatch one client message (`heartbeat`, `lock.acquire`, `lock.release`, `lock.renew`).

        Args:
            conn (Connection): Sender.
            raw (str): Raw JSON text frame; malformed, unknown or invalid messages get an `error` reply.
        """
        try:
            message = json.loads(raw)
            message_type = message["type"]
        except (ValueError, KeyError, TypeError):
            await conn.send({"type": "error", "message": "Malformed message"})
            return

        try:
            if message_type == "heartbeat":
                await self.heartbeat(conn)
            elif message_type == "lock.acquire":
                await self.acquire(conn, LockTarget.model_validate(message))
            elif message_type == "lock.release":
                await self.release(conn, LockTarget.model_validate(message))
            elif message_type == "lock.renew":
                await self.renew(conn, LockRenew.model_validate(message))
            else:
                await conn.send({"type": "error", "message": f"Unknown message type '{message_type}'"})
        except ValidationError:
            await conn.send({"type": "error", "message": f"Invalid '{message_type}' message"})

    async def publish_spec_updated(
        self, workspace_id: uuid.UUID, *, version: int, spec: dict[str, Any] | None, actor_id: str
    ) -> None:
        """Tell collaborators that the pipeline spec was saved.

        Args:
            workspace_id (uuid.UUID): Workspace id.
            version (int): New spec version.
            spec (dict[str, Any] | None): New spec content.
            actor_id (str): User who saved it.
        """
        await store.publish(
            workspace_id,
            {"type": "spec.updated", "version": version, "spec": spec, "actor_id": actor_id},
        )

    async def evict_member(self, workspace_id: uuid.UUID, user_id: uuid.UUID | str) -> None:
        """Cut a removed member off: free their locks, clear presence and signal `member.removed`.

        Args:
            workspace_id (uuid.UUID): Workspace id.
            user_id (uuid.UUID | str): User who lost access.
        """
        target = str(user_id)
        released = await store.locks_release_where(workspace_id, lambda lock: lock["user_id"] == target)
        for lock in released:
            await store.publish(workspace_id, {"type": "lock.released", **lock, "reason": "removed"})
        if await store.presence_remove(workspace_id, target):
            await store.publish(workspace_id, {"type": "presence.left", "user_id": target})
        await store.publish(workspace_id, {"type": "member.removed", "user_id": target})

# Process-wide singleton shared by the WebSocket route and REST handlers.
hub = Hub()
