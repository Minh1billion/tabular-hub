"""Whitebox tests for the collaboration hub (presence, element locks, fan-out).

The Redis-backed `store` is replaced by an in-memory fake that mirrors its semantics, so these tests
need neither Redis nor Lua support.
"""
import asyncio
import functools
import json
import uuid

import pytest

from app.core.config import settings
from app.modules.collab import hub as hub_module
from app.modules.collab.hub import CLOSE_REMOVED, Connection, Hub, Room
from app.modules.collab.schemas import LockRenew, LockTarget


def async_test(fn):
    """Run an async test function to completion (pytest-asyncio is not a dependency)."""

    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        return asyncio.run(fn(*args, **kwargs))

    return wrapper


async def eventually(condition, timeout=2.0):
    loop = asyncio.get_running_loop()
    end = loop.time() + timeout
    while not condition():
        if loop.time() > end:
            raise AssertionError("condition not met in time")
        await asyncio.sleep(0.005)


class FakeWebSocket:
    def __init__(self, fail_send=False, fail_close=False):
        self.sent: list[str] = []
        self.closed_with = None
        self.fail_send = fail_send
        self.fail_close = fail_close

    async def send_text(self, text):
        if self.fail_send:
            raise RuntimeError("socket gone")
        self.sent.append(text)

    async def close(self, code=1000, reason=""):
        if self.fail_close:
            raise RuntimeError("already closed")
        self.closed_with = (code, reason)

    def messages(self):
        return [json.loads(text) for text in self.sent]


class FakePubSub:
    def __init__(self):
        self.channels: list[str] = []
        self.unsubscribed: list[str] = []
        self.closed = False
        self.queue: asyncio.Queue = asyncio.Queue()

    async def subscribe(self, channel):
        self.channels.append(channel)

    async def unsubscribe(self, channel):
        self.unsubscribed.append(channel)

    async def aclose(self):
        self.closed = True

    async def listen(self):
        while True:
            item = await self.queue.get()
            if item is None:
                return
            yield item

    def push(self, data, type="message"):
        self.queue.put_nowait({"type": type, "data": data if isinstance(data, str) else json.dumps(data)})

    def finish(self):
        self.queue.put_nowait(None)


class FakeStore:
    """In-memory stand-in for `app.modules.collab.store` with the same observable behavior."""

    def __init__(self):
        self.presence: dict[str, dict[str, dict]] = {}
        self.locks: dict[str, dict[tuple[str, str], tuple[str, str]]] = {}
        self.events: list[dict] = []
        self.pubsubs: list[FakePubSub] = []

    def client(self):
        return self

    def pubsub(self):
        pubsub = FakePubSub()
        self.pubsubs.append(pubsub)
        return pubsub

    @staticmethod
    def channel(workspace_id):
        return f"collab:ws:{workspace_id}"

    async def publish(self, workspace_id, event):
        self.events.append(event)

    def events_of(self, event_type):
        return [event for event in self.events if event["type"] == event_type]

    async def presence_touch(self, workspace_id, user):
        users = self.presence.setdefault(str(workspace_id), {})
        is_new = user["id"] not in users
        users[user["id"]] = user
        return is_new

    async def presence_remove(self, workspace_id, user_id):
        return self.presence.get(str(workspace_id), {}).pop(user_id, None) is not None

    async def presence_list(self, workspace_id):
        users = self.presence.get(str(workspace_id), {})
        return sorted(users.values(), key=lambda user: user["id"])

    @staticmethod
    def _holder(kind, element_id, owner):
        return {"kind": kind, "id": element_id, "user_id": owner[0], "conn_id": owner[1]}

    async def lock_acquire(self, workspace_id, kind, element_id, user_id, conn_id):
        locks = self.locks.setdefault(str(workspace_id), {})
        owner = (user_id, conn_id)
        current = locks.get((kind, element_id))
        if current is None:
            locks[(kind, element_id)] = owner
            return "acquired", self._holder(kind, element_id, owner)
        if current == owner:
            return "renewed", self._holder(kind, element_id, owner)
        return "denied", self._holder(kind, element_id, current)

    async def lock_renew(self, workspace_id, kind, element_id, user_id, conn_id):
        return self.locks.get(str(workspace_id), {}).get((kind, element_id)) == (user_id, conn_id)

    async def lock_release(self, workspace_id, kind, element_id, user_id, conn_id):
        locks = self.locks.get(str(workspace_id), {})
        if locks.get((kind, element_id)) == (user_id, conn_id):
            del locks[(kind, element_id)]
            return True
        return False

    async def locks_list(self, workspace_id):
        locks = self.locks.get(str(workspace_id), {})
        return [self._holder(kind, element_id, owner) for (kind, element_id), owner in locks.items()]

    async def locks_release_where(self, workspace_id, predicate):
        locks = self.locks.get(str(workspace_id), {})
        released = []
        for (kind, element_id), owner in list(locks.items()):
            holder = self._holder(kind, element_id, owner)
            if predicate(holder):
                del locks[(kind, element_id)]
                released.append(holder)
        return released


@pytest.fixture()
def store(monkeypatch):
    fake = FakeStore()
    monkeypatch.setattr(hub_module, "store", fake)
    return fake


WS = uuid.uuid4()


def make_conn(user_id="u1", can_edit=True, workspace_id=WS, **socket_kwargs):
    user = {"id": user_id, "email": f"{user_id}@t.invalid", "display_name": user_id, "avatar_url": None}
    return Connection(FakeWebSocket(**socket_kwargs), workspace_id, user, can_edit=can_edit)


# --- Connection -----------------------------------------------------------------------------------------------------


@async_test
async def test_send_serializes_dicts_and_forwards_strings_as_is():
    conn = make_conn()
    await conn.send({"type": "pong", "id": uuid.UUID(int=1)})
    await conn.send('{"already": "serialized"}')
    assert conn.websocket.sent[1] == '{"already": "serialized"}'
    assert conn.websocket.messages()[0] == {"type": "pong", "id": str(uuid.UUID(int=1))}


@async_test
async def test_send_is_a_noop_after_close():
    conn = make_conn()
    await conn.close(1000)
    await conn.send({"type": "pong"})
    assert conn.websocket.sent == []


@async_test
async def test_send_failure_marks_connection_closed_without_raising():
    conn = make_conn(fail_send=True)
    await conn.send({"type": "pong"})
    assert conn.closed is True


@async_test
async def test_close_is_idempotent_and_swallows_errors():
    conn = make_conn()
    await conn.close(4403, "removed")
    await conn.close(1000, "again")
    assert conn.websocket.closed_with == (4403, "removed")
    failing = make_conn(fail_close=True)
    await failing.close(1000)
    assert failing.closed is True


def test_room_user_connections_returns_all_tabs_of_a_user():
    room = Room(WS)
    first, second, other = make_conn("u1"), make_conn("u1"), make_conn("u2")
    for conn in (first, second, other):
        room.connections[conn.id] = conn
    assert {conn.id for conn in room.user_connections("u1")} == {first.id, second.id}
    assert room.user_connections("nobody") == []


# --- join / leave ---------------------------------------------------------------------------------------------------


@async_test
async def test_first_join_creates_room_subscribes_and_announces_presence(store):
    hub = Hub()
    conn = make_conn()
    await hub.join(conn)
    room = hub._rooms[str(WS)]
    assert len(room.tasks) == 2
    assert store.pubsubs[0].channels == [f"collab:ws:{WS}"]
    assert store.events_of("presence.joined") == [{"type": "presence.joined", "user": conn.user}]


@async_test
async def test_second_tab_of_same_user_is_not_announced_again(store):
    hub = Hub()
    await hub.join(make_conn("u1"))
    await hub.join(make_conn("u1"))
    assert len(store.events_of("presence.joined")) == 1


@async_test
async def test_second_user_reuses_the_room_subscription(store):
    hub = Hub()
    await hub.join(make_conn("u1"))
    await hub.join(make_conn("u2"))
    assert len(store.pubsubs) == 1
    assert len(hub._rooms[str(WS)].connections) == 2
    assert len(store.events_of("presence.joined")) == 2


@async_test
async def test_leave_releases_held_locks_and_ends_presence(store):
    hub = Hub()
    conn = make_conn()
    await hub.join(conn)
    await hub.acquire(conn, LockTarget(kind="node", id="n1"))
    await hub.leave(conn)
    released = store.events_of("lock.released")
    assert released[0]["id"] == "n1" and released[0]["reason"] == "disconnected"
    assert store.events_of("presence.left") == [{"type": "presence.left", "user_id": "u1"}]
    assert await store.locks_list(WS) == []


@async_test
async def test_leave_keeps_presence_until_the_users_last_tab_closes(store):
    hub = Hub()
    first, second = make_conn("u1"), make_conn("u1")
    await hub.join(first)
    await hub.join(second)
    await hub.leave(first)
    assert store.events_of("presence.left") == []
    assert str(WS) in hub._rooms
    await hub.leave(second)
    assert len(store.events_of("presence.left")) == 1


@async_test
async def test_last_leave_shuts_the_room_down(store):
    hub = Hub()
    conn = make_conn()
    await hub.join(conn)
    room = hub._rooms[str(WS)]
    await hub.leave(conn)
    assert str(WS) not in hub._rooms
    assert all(task.done() for task in room.tasks)
    assert store.pubsubs[0].unsubscribed == [f"collab:ws:{WS}"]
    assert store.pubsubs[0].closed is True


@async_test
async def test_leave_survives_store_failures(store, monkeypatch):
    hub = Hub()
    conn = make_conn()
    await hub.join(conn)

    async def boom(*args, **kwargs):
        raise RuntimeError("redis down")

    monkeypatch.setattr(store, "locks_release_where", boom)
    await hub.leave(conn)
    assert str(WS) not in hub._rooms


@async_test
async def test_shutdown_tolerates_pubsub_errors(store):
    hub = Hub()
    conn = make_conn()
    await hub.join(conn)

    async def boom(channel):
        raise RuntimeError("connection reset")

    store.pubsubs[0].unsubscribe = boom
    await hub.leave(conn)
    assert str(WS) not in hub._rooms


# --- state / heartbeat ----------------------------------------------------------------------------------------------


@async_test
async def test_state_lists_users_and_locks(store):
    hub = Hub()
    conn = make_conn()
    await hub.join(conn)
    await hub.acquire(conn, LockTarget(kind="edge", id="a:b"))
    state = await hub.state(WS)
    assert [user["id"] for user in state["users"]] == ["u1"]
    assert state["locks"] == [{"kind": "edge", "id": "a:b", "user_id": "u1", "conn_id": conn.id}]


@async_test
async def test_heartbeat_replies_pong_and_reannounces_expired_presence(store):
    hub = Hub()
    conn = make_conn()
    await hub.join(conn)
    store.presence[str(WS)].clear()  # simulate the presence TTL expiring
    await hub.heartbeat(conn)
    assert len(store.events_of("presence.joined")) == 2
    assert conn.websocket.messages() == [{"type": "pong"}]
    await hub.heartbeat(conn)
    assert len(store.events_of("presence.joined")) == 2


# --- locks ----------------------------------------------------------------------------------------------------------


@async_test
async def test_view_only_connection_cannot_lock(store):
    hub = Hub()
    conn = make_conn(can_edit=False)
    await hub.acquire(conn, LockTarget(kind="node", id="n1"))
    assert conn.websocket.messages() == [{"type": "lock.denied", "kind": "node", "id": "n1", "reason": "readonly"}]
    assert conn.held == set()


@async_test
async def test_acquire_publishes_once_and_tracks_the_lock(store):
    hub = Hub()
    conn = make_conn()
    target = LockTarget(kind="node", id="n1")
    await hub.acquire(conn, target)
    await hub.acquire(conn, target)  # re-acquire by the same owner only renews
    assert conn.held == {("node", "n1")}
    acquired = store.events_of("lock.acquired")
    assert acquired == [{"type": "lock.acquired", "kind": "node", "id": "n1", "user_id": "u1", "conn_id": conn.id}]


@async_test
async def test_acquire_is_denied_when_someone_else_holds_the_lock(store):
    hub = Hub()
    owner, other = make_conn("u1"), make_conn("u2")
    target = LockTarget(kind="node", id="n1")
    await hub.acquire(owner, target)
    await hub.acquire(other, target)
    denied = other.websocket.messages()[0]
    assert denied["type"] == "lock.denied" and denied["reason"] == "locked"
    assert denied["user_id"] == "u1" and denied["conn_id"] == owner.id
    assert other.held == set()


@async_test
async def test_acquire_enforces_the_per_connection_limit(store, monkeypatch):
    monkeypatch.setattr(settings, "COLLAB_MAX_LOCKS_PER_CONNECTION", 1)
    hub = Hub()
    conn = make_conn()
    await hub.acquire(conn, LockTarget(kind="node", id="n1"))
    await hub.acquire(conn, LockTarget(kind="node", id="n2"))
    assert conn.websocket.messages() == [{"type": "lock.denied", "kind": "node", "id": "n2", "reason": "limit"}]
    await hub.acquire(conn, LockTarget(kind="node", id="n1"))  # already held: allowed at the limit
    assert conn.held == {("node", "n1")}


@async_test
async def test_release_publishes_only_for_the_owner(store):
    hub = Hub()
    owner, other = make_conn("u1"), make_conn("u2")
    target = LockTarget(kind="node", id="n1")
    await hub.acquire(owner, target)
    await hub.release(other, target)
    assert store.events_of("lock.released") == []
    await hub.release(owner, target)
    released = store.events_of("lock.released")
    assert len(released) == 1 and released[0]["reason"] == "released"
    assert owner.held == set()


@async_test
async def test_renew_reports_lost_locks_and_keeps_valid_ones(store):
    hub = Hub()
    conn = make_conn()
    await hub.acquire(conn, LockTarget(kind="node", id="keep"))
    await hub.acquire(conn, LockTarget(kind="node", id="lost"))
    del store.locks[str(WS)][("node", "lost")]  # the lock key expired
    await hub.renew(conn, LockRenew())
    assert conn.websocket.messages() == [{"type": "lock.lost", "kind": "node", "id": "lost"}]
    assert conn.held == {("node", "keep")}


@async_test
async def test_renew_ignores_items_the_connection_does_not_hold(store):
    hub = Hub()
    conn = make_conn()
    await hub.acquire(conn, LockTarget(kind="node", id="n1"))
    await hub.renew(conn, LockRenew(items=[LockTarget(kind="node", id="n1"), LockTarget(kind="edge", id="x")]))
    assert conn.websocket.sent == []
    assert conn.held == {("node", "n1")}


# --- message dispatch -----------------------------------------------------------------------------------------------


@pytest.mark.parametrize("raw", ["not json", "{}", "[]", "null", '{"type": }'])
@async_test
async def test_handle_rejects_malformed_messages(store, raw):
    conn = make_conn()
    await Hub().handle(conn, raw)
    assert conn.websocket.messages() == [{"type": "error", "message": "Malformed message"}]


@async_test
async def test_handle_rejects_unknown_types(store):
    conn = make_conn()
    await Hub().handle(conn, json.dumps({"type": "dance"}))
    assert conn.websocket.messages() == [{"type": "error", "message": "Unknown message type 'dance'"}]


@async_test
async def test_handle_rejects_invalid_payloads(store):
    conn = make_conn()
    await Hub().handle(conn, json.dumps({"type": "lock.acquire", "kind": "planet", "id": "x"}))
    assert conn.websocket.messages() == [{"type": "error", "message": "Invalid 'lock.acquire' message"}]


@async_test
async def test_handle_dispatches_every_supported_message(store):
    hub = Hub()
    conn = make_conn()
    await hub.handle(conn, json.dumps({"type": "heartbeat"}))
    await hub.handle(conn, json.dumps({"type": "lock.acquire", "kind": "node", "id": "n1"}))
    assert conn.held == {("node", "n1")}
    await hub.handle(conn, json.dumps({"type": "lock.renew"}))
    await hub.handle(conn, json.dumps({"type": "lock.release", "kind": "node", "id": "n1"}))
    assert conn.held == set()
    assert conn.websocket.messages() == [{"type": "pong"}]


# --- publishing / eviction ------------------------------------------------------------------------------------------


@async_test
async def test_publish_spec_updated_broadcasts_version_and_actor(store):
    await Hub().publish_spec_updated(WS, version=4, spec={"nodes": []}, actor_id="u1")
    assert store.events == [{"type": "spec.updated", "version": 4, "spec": {"nodes": []}, "actor_id": "u1"}]


@async_test
async def test_evict_member_frees_only_that_users_state(store):
    hub = Hub()
    removed, staying = make_conn("u1"), make_conn("u2")
    for conn in (removed, staying):
        await hub.join(conn)
    await hub.acquire(removed, LockTarget(kind="node", id="mine"))
    await hub.acquire(staying, LockTarget(kind="node", id="theirs"))
    store.events.clear()
    await hub.evict_member(WS, "u1")
    assert [event["type"] for event in store.events] == ["lock.released", "presence.left", "member.removed"]
    assert store.events[0]["reason"] == "removed" and store.events[0]["id"] == "mine"
    assert store.events[-1]["user_id"] == "u1"
    assert [lock["id"] for lock in await store.locks_list(WS)] == ["theirs"]


# --- fan-out loops --------------------------------------------------------------------------------------------------


def make_room(*conns):
    room = Room(WS)
    room.pubsub = FakePubSub()
    for conn in conns:
        room.connections[conn.id] = conn
    return room


@async_test
async def test_forward_relays_raw_events_and_skips_noise(store):
    first, second = make_conn("u1"), make_conn("u2")
    room = make_room(first, second)
    raw = json.dumps({"type": "lock.acquired", "id": "n1"})
    room.pubsub.push("1", type="subscribe")  # not a message
    room.pubsub.push("{broken json")
    room.pubsub.push(raw)
    room.pubsub.finish()
    await Hub()._forward(room)
    assert first.websocket.sent == [raw]
    assert second.websocket.sent == [raw]


@async_test
async def test_forward_kicks_removed_members_instead_of_relaying(store):
    removed, staying = make_conn("u1"), make_conn("u2")
    room = make_room(removed, staying)
    room.pubsub.push({"type": "member.removed", "user_id": "u1"})
    room.pubsub.finish()
    await Hub()._forward(room)
    assert removed.websocket.messages() == [{"type": "kicked", "reason": "removed"}]
    assert removed.websocket.closed_with == (CLOSE_REMOVED, "removed")
    assert staying.websocket.sent == []


@async_test
async def test_forward_survives_a_crashing_subscription(store):
    room = make_room(make_conn())

    async def broken():
        raise RuntimeError("pubsub died")
        yield  # pragma: no cover

    room.pubsub.listen = broken
    await Hub()._forward(room)  # logs and returns instead of raising


@async_test
async def test_reconcile_sends_sync_only_when_state_changes(store, monkeypatch):
    monkeypatch.setattr(settings, "COLLAB_SYNC_INTERVAL_SECONDS", 0.01)
    hub = Hub()
    conn = make_conn()
    room = make_room(conn)
    store.presence[str(WS)] = {"u1": conn.user}
    task = asyncio.create_task(hub._reconcile(room))
    try:
        await eventually(lambda: len(conn.websocket.sent) == 1)
        first = conn.websocket.messages()[0]
        assert first["type"] == "sync" and first["users"] == [conn.user] and first["locks"] == []
        await asyncio.sleep(0.06)
        assert len(conn.websocket.sent) == 1  # unchanged state: nothing re-sent
        await store.lock_acquire(WS, "node", "n1", "u1", conn.id)
        await eventually(lambda: len(conn.websocket.sent) == 2)
        assert conn.websocket.messages()[1]["locks"][0]["id"] == "n1"
    finally:
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task


@async_test
async def test_reconcile_keeps_running_after_a_failed_pass(store, monkeypatch):
    monkeypatch.setattr(settings, "COLLAB_SYNC_INTERVAL_SECONDS", 0.01)
    conn = make_conn()
    room = make_room(conn)
    original = store.presence_list
    calls = {"n": 0}

    async def flaky(workspace_id):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("redis blip")
        return await original(workspace_id)

    monkeypatch.setattr(store, "presence_list", flaky)
    task = asyncio.create_task(Hub()._reconcile(room))
    try:
        await eventually(lambda: len(conn.websocket.sent) == 1)
        assert calls["n"] >= 2
    finally:
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
