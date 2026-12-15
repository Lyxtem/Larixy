# SPDX-License-Identifier: Apache-2.0
"""The low-level gateway client, built on websockets.

Mirrors ``gateway/client.ts`` in the TypeScript SDK: an explicit state
machine over one WebSocket — connect -> HELLO -> IDENTIFY (or RESUME
while the 60 s replay window lasts) -> READY. Heartbeats run on the
server-given interval, a missed ACK marks the connection a zombie and
forces a resume, fatal close codes surface instead of looping forever,
and reconnects use exponential backoff with jitter.

The gateway URL is resolved through ``GET /gateway/bot`` by the caller;
the client appends the API version and encoding parameters the gateway
requires (``?v=1&encoding=json``).
"""

from __future__ import annotations

import asyncio
import inspect
import json
import platform
import random
from typing import Any, Awaitable, Callable, Optional
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from websockets.asyncio.client import connect as ws_connect
from websockets.exceptions import ConnectionClosed

from ..errors import GatewayCloseError, GatewayError
from ..types import (
    FATAL_CLOSE_CODES,
    SESSION_DEAD_CLOSE_CODES,
    GatewayOpcode,
)
from ..version import GATEWAY_VERSION, VERSION

DEFAULT_GATEWAY_URL = "wss://larixy.xyz/gateway"

Handler = Callable[[Any], Any]


# --- payload helpers (also the unit-tested wire format) -------------------


def encode_payload(
    op: int,
    d: Any = None,
    *,
    s: Optional[int] = None,
    t: Optional[str] = None,
) -> str:
    """Serialize one gateway envelope to its JSON wire form."""
    payload: dict[str, Any] = {"op": int(op), "d": d}
    if s is not None:
        payload["s"] = s
    if t is not None:
        payload["t"] = t
    return json.dumps(payload)


def decode_payload(raw: str | bytes) -> dict[str, Any]:
    """Parse one gateway frame; raises GatewayError on a malformed frame."""
    if isinstance(raw, bytes):
        raw = raw.decode("utf-8")
    try:
        payload = json.loads(raw)
    except (ValueError, UnicodeDecodeError) as error:
        raise GatewayError("Received a non-JSON gateway frame") from error
    if not isinstance(payload, dict) or not isinstance(payload.get("op"), int):
        raise GatewayError("Received a gateway frame without an opcode")
    return payload


def build_identify(
    token: str,
    *,
    properties: Optional[dict[str, Any]] = None,
    presence: Optional[dict[str, Any]] = None,
    flags: Optional[int] = None,
    ignored_events: Optional[list[str]] = None,
    shard: Optional[list[int]] = None,
    initial_guild_id: Optional[str] = None,
) -> dict[str, Any]:
    """The op 2 payload. The token goes in raw, WITHOUT the ``Bot `` prefix
    used by the REST Authorization header. There is deliberately no
    ``intents`` field: Larixy does not have gateway intents."""
    merged_properties = {
        "os": platform.system().lower(),
        "browser": f"larixy-python {VERSION}",
        "device": f"larixy-python {VERSION}",
    }
    if properties:
        merged_properties.update(properties)
    data: dict[str, Any] = {"token": token, "properties": merged_properties}
    if presence is not None:
        data["presence"] = presence
    if flags is not None:
        data["flags"] = flags
    if ignored_events is not None:
        data["ignored_events"] = ignored_events
    if shard is not None:
        data["shard"] = shard
    if initial_guild_id is not None:
        data["initial_guild_id"] = initial_guild_id
    return {"op": int(GatewayOpcode.IDENTIFY), "d": data}


def build_resume(token: str, session_id: str, seq: int) -> dict[str, Any]:
    """The op 6 payload. Resume must happen within 60 s of the disconnect."""
    return {
        "op": int(GatewayOpcode.RESUME),
        "d": {"token": token, "session_id": session_id, "seq": seq},
    }


def build_heartbeat(seq: Optional[int]) -> dict[str, Any]:
    return {"op": int(GatewayOpcode.HEARTBEAT), "d": seq}


def with_gateway_query(url: str) -> str:
    """Append the ``?v=<version>&encoding=json`` parameters the gateway
    requires, unless already present. A missing version is a fatal close
    (4012, "Invalid API version"), and the URL from GET /gateway/bot
    carries neither parameter."""
    parts = urlsplit(url)
    params = dict(parse_qsl(parts.query))
    if "v" not in params:
        params["v"] = str(GATEWAY_VERSION)
    if "encoding" not in params:
        params["encoding"] = "json"
    return urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urlencode(params), parts.fragment)
    )


class GatewayClient:
    """A state-machine WebSocket connection to the gateway.

    Handlers are registered with :meth:`on` under the raw dispatch name
    (``MESSAGE_CREATE``, ``INTERACTION_CREATE``, ...) and receive the
    payload's ``d``. Lifecycle handlers live under ``disconnected``
    (``{code, reason, fatal}``), ``reconnecting`` (``{attempt, delay_ms}``)
    and ``error``.
    """

    def __init__(
        self,
        *,
        token: str,
        url: Optional[str] = None,
        resolve_url: Optional[Callable[[], Awaitable[str]]] = None,
        presence: Optional[dict[str, Any]] = None,
        flags: Optional[int] = None,
        ignored_events: Optional[list[str]] = None,
        shard: Optional[list[int]] = None,
        properties: Optional[dict[str, Any]] = None,
        reconnect_max_attempts: Optional[int] = None,
        reconnect_base_delay_ms: int = 1000,
        reconnect_max_delay_ms: int = 30000,
    ) -> None:
        self._token = token
        self._url = url
        self._resolve_url = resolve_url
        self._presence = presence
        self._flags = flags
        self._ignored_events = ignored_events
        self._shard = shard
        self._properties = properties
        self._reconnect_max_attempts = reconnect_max_attempts
        self._reconnect_base_delay_ms = reconnect_base_delay_ms
        self._reconnect_max_delay_ms = reconnect_max_delay_ms

        self.state: str = "idle"
        self.session_id: Optional[str] = None
        self.last_seq: Optional[int] = None
        #: The bot's own user object, from READY.
        self.user: Optional[dict[str, Any]] = None

        self._handlers: dict[str, list[Handler]] = {}
        self._ws: Any = None
        self._run_task: Optional[asyncio.Task[None]] = None
        self._heartbeat_task: Optional[asyncio.Task[None]] = None
        self._heartbeat_acked = True
        self._manual_close = False
        self._reconnect_attempts = 0
        self._ready_future: Optional[asyncio.Future[None]] = None
        self._resume_requested = False
        self._last_presence: Optional[dict[str, Any]] = None
        self._pending_presence: Optional[dict[str, Any]] = None
        self._presence_retry_task: Optional[asyncio.Task[None]] = None

    # --- handler registration -------------------------------------------

    def on(self, event: str) -> Callable[[Handler], Handler]:
        """Decorator: register a handler for a dispatch or lifecycle event."""

        def decorator(fn: Handler) -> Handler:
            self.add_listener(event, fn)
            return fn

        return decorator

    def add_listener(self, event: str, fn: Handler) -> None:
        self._handlers.setdefault(event, []).append(fn)

    def _emit(self, event: str, data: Any = None) -> None:
        for handler in list(self._handlers.get(event, [])):
            try:
                result = handler(data)
                if inspect.isawaitable(result):
                    asyncio.ensure_future(self._guard(result, event))
            except Exception as error:  # a handler must not kill the socket loop
                if event != "error":
                    self._emit("error", error)

    async def _guard(self, awaitable: Awaitable[Any], event: str) -> None:
        try:
            await awaitable
        except Exception as error:
            if event != "error":
                self._emit("error", error)

    # --- connection lifecycle --------------------------------------------

    async def connect(self) -> None:
        """Open the connection; resolves on the first READY or RESUMED."""
        if self._run_task is not None and not self._run_task.done():
            if self._ready_future is not None:
                await self._ready_future
            return
        self._manual_close = False
        loop = asyncio.get_running_loop()
        self._ready_future = loop.create_future()
        self._run_task = asyncio.ensure_future(self._run())
        await self._ready_future

    def disconnect(self) -> None:
        """Close for good: no reconnect, a pending connect() rejects."""
        self._manual_close = True
        if self._presence_retry_task is not None:
            self._presence_retry_task.cancel()
            self._presence_retry_task = None
        self._pending_presence = None
        self.state = "closed"
        if self._run_task is not None:
            self._run_task.cancel()
            self._run_task = None
        self._settle_ready(GatewayError("Disconnected by the client"))

    async def wait_closed(self) -> None:
        """Wait until the run loop ends (after disconnect or a fatal close)."""
        if self._run_task is not None:
            try:
                await self._run_task
            except asyncio.CancelledError:
                pass

    # --- gateway commands ---------------------------------------------------

    def send(self, op: int, data: Any = None) -> None:
        """Raw opcode escape hatch. Raises when the socket is not open."""
        ws = self._ws
        if ws is None:
            raise GatewayError("Gateway socket is not open")
        frame = encode_payload(op, data)
        asyncio.ensure_future(self._send_frame(ws, frame))

    async def _send_frame(self, ws: Any, frame: str) -> None:
        try:
            await ws.send(frame)
        except Exception:
            # The close path owns recovery.
            pass

    def update_presence(self, presence: dict[str, Any]) -> None:
        """op 3: update the session presence.

        Rich Presence: ``activities`` holds at most one activity in V1
        (bots only; dicts or ActivityBuilder). Omitting ``activities``
        leaves the activity unchanged; ``[]`` or ``None`` clears it.
        Non-fatal rejections arrive as PRESENCE_ERROR. On
        ``rate_limited`` the SDK waits ``retry_after`` seconds and
        sends only the latest presence requested in the meantime;
        intermediate requests during the wait are dropped here.
        """
        normalized = _normalize_presence(presence)
        self._last_presence = normalized
        if self._presence_retry_task is not None and not self._presence_retry_task.done():
            self._pending_presence = normalized
            return
        self.send(GatewayOpcode.PRESENCE_UPDATE, normalized)

    def _handle_presence_error(self, data: Any) -> None:
        if not isinstance(data, dict) or data.get("code") != "rate_limited":
            return
        if self._presence_retry_task is not None and not self._presence_retry_task.done():
            return
        self._pending_presence = self._last_presence
        try:
            delay = max(0.0, float(data.get("retry_after") or 0))
        except (TypeError, ValueError):
            delay = 0.0
        self._presence_retry_task = asyncio.ensure_future(self._retry_presence(delay))

    async def _retry_presence(self, delay: float) -> None:
        try:
            await asyncio.sleep(delay)
        except asyncio.CancelledError:
            return
        pending, self._pending_presence = self._pending_presence, None
        self._presence_retry_task = None
        if pending is not None and not self._manual_close:
            try:
                self.send(GatewayOpcode.PRESENCE_UPDATE, pending)
            except GatewayError:
                pass  # socket gone; next update_presence after reconnect wins

    def request_guild_members(self, payload: dict[str, Any]) -> None:
        """op 8: request guild members (answer arrives as GUILD_MEMBERS_CHUNK)."""
        self.send(GatewayOpcode.REQUEST_GUILD_MEMBERS, payload)

    def lazy_request(self, payload: Any) -> None:
        """op 14: lazy-load a channel/guild slice not received yet."""
        self.send(GatewayOpcode.LAZY_REQUEST, payload)

    def update_voice_state(self, payload: Any) -> None:
        """op 4: join/move/leave a voice channel."""
        self.send(GatewayOpcode.VOICE_STATE_UPDATE, payload)

    # --- internals -----------------------------------------------------------

    def _settle_ready(self, error: Optional[Exception] = None) -> None:
        future = self._ready_future
        if future is None or future.done():
            return
        if error is not None:
            future.set_exception(error)
        else:
            future.set_result(None)

    async def _run(self) -> None:
        while not self._manual_close:
            code, reason = 1006, ""
            try:
                url = self._url
                if url is None and self._resolve_url is not None:
                    url = await self._resolve_url()
                if not url:
                    url = DEFAULT_GATEWAY_URL
                self.state = "resuming" if self.session_id else "connecting"
                async with ws_connect(with_gateway_query(url)) as ws:
                    self._ws = ws
                    code, reason = await self._session(ws)
            except asyncio.CancelledError:
                raise
            except ConnectionClosed as error:
                code, reason = _close_info(error)
            except Exception as error:
                if self._manual_close:
                    return
                self._emit("error", error if isinstance(error, Exception) else GatewayError(str(error)))
                code, reason = 1006, ""
            finally:
                self._ws = None
                self._stop_heartbeat()

            if self._manual_close:
                return

            if code in FATAL_CLOSE_CODES:
                self.session_id = None
                self.last_seq = None
                error = GatewayCloseError(code, reason, True)
                self.state = "closed"
                self._emit("disconnected", {"code": code, "reason": reason, "fatal": True})
                self._settle_ready(error)
                return

            if code in SESSION_DEAD_CLOSE_CODES:
                self.session_id = None
                self.last_seq = None
                self.user = None

            self._emit("disconnected", {"code": code, "reason": reason, "fatal": False})

            # Reconnect with exponential backoff and jitter.
            self._reconnect_attempts += 1
            if (
                self._reconnect_max_attempts is not None
                and self._reconnect_attempts > self._reconnect_max_attempts
            ):
                error = GatewayCloseError(1006, "Reconnect attempts exhausted", True)
                self.state = "closed"
                self._emit(
                    "disconnected",
                    {"code": error.code, "reason": error.reason, "fatal": True},
                )
                self._settle_ready(error)
                return
            backoff = min(
                self._reconnect_max_delay_ms,
                self._reconnect_base_delay_ms * 2 ** (self._reconnect_attempts - 1),
            )
            delay_ms = backoff + random.random() * min(250, backoff)
            self.state = "reconnecting"
            self._emit(
                "reconnecting",
                {"attempt": self._reconnect_attempts, "delay_ms": delay_ms},
            )
            try:
                await asyncio.sleep(delay_ms / 1000.0)
            except asyncio.CancelledError:
                raise

    async def _session(self, ws: Any) -> tuple[int, str]:
        """Run one socket session; returns the (code, reason) it ended with."""
        self._resume_requested = False
        try:
            async for raw in ws:
                try:
                    payload = decode_payload(raw)
                except GatewayError as error:
                    self._emit("error", error)
                    continue
                await self._handle_payload(ws, payload)
                if self._resume_requested:
                    # op RECONNECT or a resumable INVALID_SESSION: the gateway
                    # closes after asking; leave now and let _run reconnect.
                    return 1000, "Reconnect requested by the gateway"
        except ConnectionClosed as error:
            return _close_info(error)
        return 1000, ""

    async def _handle_payload(self, ws: Any, payload: dict[str, Any]) -> None:
        seq = payload.get("s")
        if isinstance(seq, int):
            self.last_seq = seq
        op = payload.get("op")
        data = payload.get("d")

        if op == int(GatewayOpcode.HELLO):
            interval = float((data or {}).get("heartbeat_interval", 45000))
            self._start_heartbeat(ws, interval)
            if self.session_id and self.last_seq is not None:
                self.state = "resuming"
                await ws.send(
                    json.dumps(build_resume(self._token, self.session_id, self.last_seq))
                )
            else:
                self.state = "identifying"
                identify = build_identify(
                    self._token,
                    properties=self._properties,
                    presence=self._presence,
                    flags=self._flags,
                    ignored_events=self._ignored_events,
                    shard=self._shard,
                )
                await ws.send(json.dumps(identify))
        elif op == int(GatewayOpcode.HEARTBEAT):
            await self._send_heartbeat(ws)
        elif op == int(GatewayOpcode.HEARTBEAT_ACK):
            self._heartbeat_acked = True
        elif op == int(GatewayOpcode.DISPATCH):
            event = payload.get("t")
            if not event:
                return
            if event == "READY":
                ready = data or {}
                self.session_id = ready.get("session_id")
                self.user = ready.get("user")
                self._reconnect_attempts = 0
                self.state = "ready"
                self._settle_ready()
            elif event == "RESUMED":
                self._reconnect_attempts = 0
                self.state = "ready"
                self._settle_ready()
            elif event == "PRESENCE_ERROR":
                self._handle_presence_error(data)
            self._emit(event, data)
        elif op == int(GatewayOpcode.RECONNECT):
            self._resume_requested = True
        elif op == int(GatewayOpcode.INVALID_SESSION):
            if data is not True:
                # Not resumable: the session is gone, identify fresh.
                self.session_id = None
                self.last_seq = None
                self.user = None
            self._resume_requested = True
        elif op == int(GatewayOpcode.GATEWAY_ERROR):
            self._emit("error", GatewayError(f"Gateway error payload: {json.dumps(data)}"))

    # --- heartbeat -----------------------------------------------------------

    def _start_heartbeat(self, ws: Any, interval_ms: float) -> None:
        self._stop_heartbeat()
        self._heartbeat_acked = True
        self._heartbeat_task = asyncio.ensure_future(
            self._heartbeat_loop(ws, interval_ms / 1000.0)
        )

    async def _heartbeat_loop(self, ws: Any, interval_seconds: float) -> None:
        try:
            while True:
                await asyncio.sleep(interval_seconds)
                if not self._heartbeat_acked:
                    # Zombie connection: the gateway stopped acknowledging.
                    await ws.close()
                    return
                await self._send_heartbeat(ws)
        except asyncio.CancelledError:
            raise
        except Exception:
            pass

    async def _send_heartbeat(self, ws: Any) -> None:
        try:
            await ws.send(json.dumps(build_heartbeat(self.last_seq)))
            self._heartbeat_acked = False
        except Exception:
            # Socket already gone; the close handler owns recovery.
            pass

    def _stop_heartbeat(self) -> None:
        if self._heartbeat_task is not None:
            self._heartbeat_task.cancel()
            self._heartbeat_task = None


def _normalize_presence(presence: dict[str, Any]) -> dict[str, Any]:
    """Convert ActivityBuilder activities to plain dicts (copy on write)."""
    activities = presence.get("activities")
    if not isinstance(activities, list):
        return presence
    converted = [
        activity.to_dict() if hasattr(activity, "to_dict") else activity
        for activity in activities
    ]
    if converted == activities:
        return presence
    return {**presence, "activities": converted}


def _close_info(error: ConnectionClosed) -> tuple[int, str]:
    rcvd = getattr(error, "rcvd", None)
    if rcvd is not None:
        return int(rcvd.code), str(rcvd.reason or "")
    return 1006, ""
