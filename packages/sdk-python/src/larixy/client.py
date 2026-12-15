# SPDX-License-Identifier: Apache-2.0
"""The high-level bot client. Mirrors ``client.ts`` in the TypeScript SDK:
a REST client and a gateway client wired together, an entity cache fed by
gateway events, entity-wrapped event handlers, and permission computation
over the cache.

Events (register with ``@client.on("message_create")`` or subclass and
define ``on_message_create``-style methods via ``@client.event``):

- ``ready`` / ``resumed`` — the client itself.
- ``message_create`` / ``message_update`` — a Message.
- ``message_delete`` — ``{id, channel_id, guild_id, raw}``.
- ``message_reaction_add`` — the raw reaction payload.
- ``guild_create`` / ``guild_update`` — a Guild; ``guild_delete`` —
  ``{id, unavailable, raw}``.
- ``guild_member_add`` / ``guild_member_update`` — a GuildMember;
  ``guild_member_remove`` — ``{guild_id, user, raw}``.
- ``channel_create`` / ``channel_update`` / ``channel_delete`` — a Channel.
- ``interaction_create`` — an Interaction (any type).
- ``modal_submit`` — an Interaction of type MODAL_SUBMIT (also delivered
  through ``interaction_create``).
- ``presence_error`` — non-fatal Rich Presence error dict
  (``{code, message, applied, retry_after?}``).
- ``raw`` — ``{t, d}`` for every gateway dispatch, before wrapping.
- ``disconnected`` — ``{code, reason, fatal}``; ``reconnecting`` —
  ``{attempt, delay_ms}``; ``error`` — an exception.
"""

from __future__ import annotations

import asyncio
import inspect
from typing import Any, Callable, Optional

import httpx

from .builders.permissions import ALL_PERMISSIONS, PermissionFlags, PermissionsBitField
from .cache import ClientCache
from .entities.channel import Channel
from .entities.guild import Guild
from .entities.interaction import Interaction
from .entities.member import GuildMember
from .entities.message import Message
from .entities.role import Role
from .entities.user import User
from .gateway.client import GatewayClient
from .rest.client import RESTClient
from .types import GATEWAY_EVENTS, InteractionType

Handler = Callable[..., Any]

_WRAPPED_EVENTS = {
    "READY",
    "RESUMED",
    "GUILD_CREATE",
    "GUILD_UPDATE",
    "GUILD_DELETE",
    "CHANNEL_CREATE",
    "CHANNEL_UPDATE",
    "CHANNEL_DELETE",
    "GUILD_MEMBER_ADD",
    "GUILD_MEMBER_UPDATE",
    "GUILD_MEMBER_REMOVE",
    "MESSAGE_CREATE",
    "MESSAGE_UPDATE",
    "MESSAGE_DELETE",
    "MESSAGE_REACTION_ADD",
    "INTERACTION_CREATE",
}


class Client:
    def __init__(
        self,
        *,
        token: str,
        origin: Optional[str] = None,
        base_url: Optional[str] = None,
        gateway_url: Optional[str] = None,
        presence: Optional[dict[str, Any]] = None,
        flags: Optional[int] = None,
        ignored_events: Optional[list[str]] = None,
        cache: bool = True,
        reconnect_max_attempts: Optional[int] = None,
        http_transport: Optional[httpx.AsyncBaseTransport] = None,
    ) -> None:
        self.rest = RESTClient(
            token=token,
            origin=origin,
            base_url=base_url,
            http_transport=http_transport,
        )
        self.cache = ClientCache()
        self.cache_enabled = cache
        #: The bot's own user, set once READY arrives.
        self.user: Optional[User] = None
        self._listeners: dict[str, list[Handler]] = {}

        async def resolve_gateway_url() -> str:
            try:
                info = await self.rest.get_gateway_bot()
                url = info.get("url")
                if isinstance(url, str) and url:
                    return url
            except Exception:
                pass
            return await self.rest.transport.gateway_url()

        self.gateway = GatewayClient(
            token=token,
            url=gateway_url,
            resolve_url=None if gateway_url else resolve_gateway_url,
            presence=presence,
            flags=flags,
            ignored_events=ignored_events,
            reconnect_max_attempts=reconnect_max_attempts,
        )
        self._wire_gateway()

    # --- event registration -------------------------------------------------

    def on(self, event: str) -> Callable[[Handler], Handler]:
        """Decorator: register a handler for a client event."""

        def decorator(fn: Handler) -> Handler:
            self.add_listener(event, fn)
            return fn

        return decorator

    def event(self, fn: Handler) -> Handler:
        """Decorator: register by function name — ``on_message_create``
        (or ``message_create``) listens to that event."""
        name = fn.__name__
        if name.startswith("on_"):
            name = name[3:]
        self.add_listener(name, fn)
        return fn

    def add_listener(self, event: str, fn: Handler) -> None:
        self._listeners.setdefault(event, []).append(fn)

    async def _dispatch(self, event: str, *args: Any) -> None:
        for handler in list(self._listeners.get(event, [])):
            try:
                result = handler(*args)
                if inspect.isawaitable(result):
                    await result
            except Exception as error:
                if event != "error":
                    await self._dispatch("error", error)

    def _emit_soon(self, event: str, *args: Any) -> None:
        asyncio.ensure_future(self._dispatch(event, *args))

    # --- lifecycle ------------------------------------------------------------

    async def login(self) -> "Client":
        """Connect the gateway and wait for the first READY."""
        await self.gateway.connect()
        return self

    async def start(self) -> None:
        """Login and run until the gateway closes for good."""
        await self.login()
        await self.gateway.wait_closed()

    def destroy(self) -> None:
        """Disconnect the gateway. REST keeps working until close()."""
        self.gateway.disconnect()

    async def close(self) -> None:
        self.destroy()
        await self.rest.close()

    async def __aenter__(self) -> "Client":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        await self.close()

    @property
    def guilds(self) -> list[Guild]:
        """Guilds currently in the cache."""
        return list(self.cache.guilds.values())

    def set_presence(self, presence: dict[str, Any]) -> None:
        """Publish this session's presence, including its Rich Presence
        activity (``activities``, at most one in V1, bots only).
        Omitting ``activities`` leaves it unchanged; ``[]`` clears it.
        Non-fatal rejections arrive as ``presence_error``."""
        self.gateway.update_presence(presence)

    # --- permissions -----------------------------------------------------------

    async def compute_guild_permissions(self, member: GuildMember) -> PermissionsBitField:
        """A member's base permissions in their guild: @everyone plus their
        roles, with the owner and ADMINISTRATOR short-circuits. Roles come
        from the cache, or from REST when the guild is not cached."""
        guild = self.cache.guilds.get(member.guild_id)
        if guild is not None and guild.owner_id is not None and guild.owner_id == member.user_id:
            return PermissionsBitField(ALL_PERMISSIONS)
        role_map = self.cache.roles.get(member.guild_id)
        if role_map is None:
            raws = await self.rest.guilds.list_roles(member.guild_id)
            roles = [Role(self, raw, member.guild_id) for raw in raws]
            if self.cache_enabled:
                self.cache.set_roles(member.guild_id, roles)
            role_map = self.cache.roles.get(member.guild_id, {})
        everyone = role_map.get(member.guild_id)
        bits = everyone.permissions.bitfield if everyone else 0
        for role_id in member.role_ids:
            role = role_map.get(role_id)
            if role is not None:
                bits |= role.permissions.bitfield
        if bits & PermissionFlags.ADMINISTRATOR:
            return PermissionsBitField(ALL_PERMISSIONS)
        return PermissionsBitField(bits)

    async def compute_channel_permissions(
        self, member: GuildMember, channel: Channel
    ) -> PermissionsBitField:
        """A member's effective permissions in one channel: the guild base
        with the channel's permission overwrites applied in order
        (@everyone, then the member's roles together, then the member)."""
        base = await self.compute_guild_permissions(member)
        if base.bitfield == ALL_PERMISSIONS:
            return base
        bits = base.bitfield
        overwrites = channel.raw.get("permission_overwrites") or []
        for overwrite in overwrites:
            if overwrite.get("type") == 0 and overwrite.get("id") == member.guild_id:
                bits = (bits & ~int(overwrite.get("deny", "0"))) | int(overwrite.get("allow", "0"))
        role_allow = 0
        role_deny = 0
        for overwrite in overwrites:
            if overwrite.get("type") == 0 and overwrite.get("id") in member.role_ids:
                role_allow |= int(overwrite.get("allow", "0"))
                role_deny |= int(overwrite.get("deny", "0"))
        bits = (bits & ~role_deny) | role_allow
        for overwrite in overwrites:
            if overwrite.get("type") == 1 and overwrite.get("id") == member.user_id:
                bits = (bits & ~int(overwrite.get("deny", "0"))) | int(overwrite.get("allow", "0"))
        return PermissionsBitField(bits)

    # --- gateway wiring ---------------------------------------------------------

    def _wire_gateway(self) -> None:
        gateway = self.gateway
        for event_name in GATEWAY_EVENTS:
            gateway.add_listener(event_name, self._make_raw_forwarder(event_name))
        gateway.add_listener(
            "disconnected", lambda info: self._emit_soon("disconnected", info)
        )
        gateway.add_listener(
            "reconnecting", lambda info: self._emit_soon("reconnecting", info)
        )
        gateway.add_listener("error", lambda error: self._emit_soon("error", error))

        gateway.add_listener("READY", self._on_ready)
        gateway.add_listener("RESUMED", lambda _d: self._emit_soon("resumed", self))
        gateway.add_listener("PRESENCE_ERROR", lambda d: self._emit_soon("presence_error", d))
        gateway.add_listener("GUILD_CREATE", self._on_guild_create)
        gateway.add_listener("GUILD_UPDATE", self._on_guild_update)
        gateway.add_listener("GUILD_DELETE", self._on_guild_delete)
        gateway.add_listener("CHANNEL_CREATE", lambda d: self._emit_soon("channel_create", self._upsert_channel(d)))
        gateway.add_listener("CHANNEL_UPDATE", lambda d: self._emit_soon("channel_update", self._upsert_channel(d)))
        gateway.add_listener("CHANNEL_DELETE", self._on_channel_delete)
        gateway.add_listener("GUILD_MEMBER_ADD", self._on_member_add)
        gateway.add_listener("GUILD_MEMBER_UPDATE", self._on_member_update)
        gateway.add_listener("GUILD_MEMBER_REMOVE", self._on_member_remove)
        gateway.add_listener("MESSAGE_CREATE", self._on_message_create)
        gateway.add_listener("MESSAGE_UPDATE", lambda d: self._emit_soon("message_update", Message(self, d)))
        gateway.add_listener("MESSAGE_DELETE", self._on_message_delete)
        gateway.add_listener("MESSAGE_REACTION_ADD", lambda d: self._emit_soon("message_reaction_add", d))
        gateway.add_listener("INTERACTION_CREATE", self._on_interaction_create)

    def _make_raw_forwarder(self, event_name: str) -> Handler:
        def forward(data: Any) -> None:
            self._emit_soon("raw", {"t": event_name, "d": data})

        return forward

    # --- wrapped event handlers ---------------------------------------------------

    def _on_ready(self, ready: dict[str, Any]) -> None:
        user = User(self, ready.get("user") or {})
        self.user = user
        if self.cache_enabled:
            self.cache.users[user.id] = user
            for stub in ready.get("guilds") or []:
                if stub.get("id") and stub["id"] not in self.cache.guilds:
                    guild = Guild(self, {"id": stub["id"], "name": ""})
                    guild.unavailable = True
                    self.cache.guilds[guild.id] = guild
        self._emit_soon("ready", self)

    def _on_guild_create(self, payload: dict[str, Any]) -> None:
        guild = self._upsert_guild(payload)
        if guild is not None:
            self._emit_soon("guild_create", guild)

    def _on_guild_update(self, payload: dict[str, Any]) -> None:
        guild = Guild(self, payload)
        if self.cache_enabled:
            self.cache.guilds[guild.id] = guild
        self._emit_soon("guild_update", guild)

    def _on_guild_delete(self, payload: dict[str, Any]) -> None:
        unavailable = payload.get("unavailable") is True
        cached = self.cache.guilds.get(payload.get("id", ""))
        if self.cache_enabled:
            if unavailable and cached is not None:
                cached.unavailable = True
            else:
                self.cache.guilds.pop(payload.get("id", ""), None)
        self._emit_soon(
            "guild_delete",
            {"id": payload.get("id"), "unavailable": unavailable, "raw": payload},
        )

    def _on_channel_delete(self, payload: dict[str, Any]) -> None:
        channel = Channel(self, payload)
        if self.cache_enabled:
            self.cache.channels.pop(channel.id, None)
        self._emit_soon("channel_delete", channel)

    def _on_member_add(self, payload: dict[str, Any]) -> None:
        member = GuildMember(self, payload, str(payload.get("guild_id", "")))
        if self.cache_enabled:
            self.cache.set_member(member)
            user = payload.get("user")
            if isinstance(user, dict):
                wrapped = User(self, user)
                self.cache.users[wrapped.id] = wrapped
        self._emit_soon("guild_member_add", member)

    def _on_member_update(self, payload: dict[str, Any]) -> None:
        member = GuildMember(self, payload, str(payload.get("guild_id", "")))
        if self.cache_enabled:
            self.cache.set_member(member)
        self._emit_soon("guild_member_update", member)

    def _on_member_remove(self, payload: dict[str, Any]) -> None:
        guild_id = str(payload.get("guild_id", ""))
        raw_user = payload.get("user") or {}
        if self.cache_enabled:
            self.cache.remove_member(guild_id, str(raw_user.get("id", "")))
        # The remove payload carries only the user's id.
        user = User(self, raw_user)
        self._emit_soon(
            "guild_member_remove",
            {"guild_id": guild_id, "user": user, "raw": payload},
        )

    def _on_message_create(self, payload: dict[str, Any]) -> None:
        message = Message(self, payload)
        if self.cache_enabled and isinstance(payload.get("author"), dict):
            author = User(self, payload["author"])
            self.cache.users[author.id] = author
        self._emit_soon("message_create", message)

    def _on_message_delete(self, payload: dict[str, Any]) -> None:
        self._emit_soon(
            "message_delete",
            {
                "id": payload.get("id"),
                "channel_id": payload.get("channel_id"),
                "guild_id": payload.get("guild_id"),
                "raw": payload,
            },
        )

    def _on_interaction_create(self, payload: dict[str, Any]) -> None:
        interaction = Interaction(self, payload)
        self._emit_soon("interaction_create", interaction)
        if interaction.type == int(InteractionType.MODAL_SUBMIT):
            self._emit_soon("modal_submit", interaction)

    # --- cache upserts ------------------------------------------------------------

    def _upsert_guild(self, payload: dict[str, Any]) -> Optional[Guild]:
        if "properties" not in payload:
            # An unavailable stub: keep any fuller cached copy.
            return self.cache.guilds.get(str(payload.get("id", "")))
        guild = Guild(self, payload["properties"])
        guild.unavailable = payload.get("unavailable") is True
        if self.cache_enabled:
            self.cache.guilds[guild.id] = guild
            self.cache.set_roles(
                guild.id,
                [Role(self, raw, guild.id) for raw in payload.get("roles") or []],
            )
            for raw_channel in payload.get("channels") or []:
                channel = Channel(self, raw_channel)
                self.cache.channels[channel.id] = channel
            for raw_member in payload.get("members") or []:
                self.cache.set_member(GuildMember(self, raw_member, guild.id))
        return guild

    def _upsert_channel(self, raw: dict[str, Any]) -> Channel:
        channel = Channel(self, raw)
        if self.cache_enabled:
            self.cache.channels[channel.id] = channel
        return channel
