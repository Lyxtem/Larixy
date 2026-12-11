# SPDX-License-Identifier: Apache-2.0
"""The GuildMember entity. Mirrors ``entities/member.ts``."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Any, Optional

from ..builders.permissions import PermissionResolvable, PermissionsBitField
from ..types import Snowflake
from .base import BaseEntity
from .message import _parse_timestamp
from .user import User

if TYPE_CHECKING:
    from ..client import Client


class GuildMember(BaseEntity):
    def __init__(
        self, client: "Client", raw: dict[str, Any], guild_id: Snowflake
    ) -> None:
        super().__init__(client, raw)
        self.guild_id = guild_id

    @property
    def id(self) -> str:  # a member is keyed by its user id
        return self.user_id

    @property
    def user_id(self) -> Snowflake:
        user = self.raw.get("user")
        if isinstance(user, dict) and user.get("id"):
            return str(user["id"])
        return str(self.raw.get("user_id", ""))

    @property
    def user(self) -> Optional[User]:
        user = self.raw.get("user")
        if isinstance(user, dict):
            return User(self._client, user)
        return None

    @property
    def nick(self) -> Optional[str]:
        nick = self.raw.get("nick")
        return str(nick) if nick else None

    @property
    def display_name(self) -> str:
        if self.nick:
            return self.nick
        user = self.user
        return user.username if user else self.user_id

    @property
    def role_ids(self) -> list[Snowflake]:
        return [str(r) for r in (self.raw.get("roles") or [])]

    @property
    def joined_at(self) -> Optional[datetime]:
        return _parse_timestamp(self.raw.get("joined_at"))

    @property
    def timeout_until(self) -> Optional[datetime]:
        return _parse_timestamp(self.raw.get("communication_disabled_until"))

    @property
    def mention(self) -> str:
        return f"<@{self.user_id}>"

    def __str__(self) -> str:
        return self.mention

    async def kick(self, *, reason: Optional[str] = None) -> None:
        await self._client.rest.guilds.kick(self.guild_id, self.user_id, reason=reason)

    async def ban(
        self, body: Optional[dict[str, Any]] = None, *, reason: Optional[str] = None
    ) -> None:
        await self._client.rest.guilds.ban(self.guild_id, self.user_id, body, reason=reason)

    async def unban(self, *, reason: Optional[str] = None) -> None:
        await self._client.rest.guilds.unban(self.guild_id, self.user_id, reason=reason)

    async def timeout(
        self, until: Optional[datetime], *, reason: Optional[str] = None
    ) -> "GuildMember":
        """Time this member out until ``until``; pass None to lift it."""
        updated = await self._client.rest.guilds.update_member(
            self.guild_id,
            self.user_id,
            {
                "communication_disabled_until": until.isoformat() if until else None,
            },
            reason=reason,
        )
        return GuildMember(self._client, updated, self.guild_id)

    async def set_nick(
        self, nick: Optional[str], *, reason: Optional[str] = None
    ) -> "GuildMember":
        updated = await self._client.rest.guilds.update_member(
            self.guild_id, self.user_id, {"nick": nick}, reason=reason
        )
        return GuildMember(self._client, updated, self.guild_id)

    async def add_role(self, role_id: Snowflake, *, reason: Optional[str] = None) -> None:
        await self._client.rest.guilds.add_member_role(
            self.guild_id, self.user_id, role_id, reason=reason
        )

    async def remove_role(
        self, role_id: Snowflake, *, reason: Optional[str] = None
    ) -> None:
        await self._client.rest.guilds.remove_member_role(
            self.guild_id, self.user_id, role_id, reason=reason
        )

    async def permissions(self) -> PermissionsBitField:
        """This member's base permissions in the guild (roles resolved,
        owner and admin short-circuits applied)."""
        return await self._client.compute_guild_permissions(self)

    async def has_permission(self, flag: PermissionResolvable) -> bool:
        permissions = await self.permissions()
        return permissions.has(flag)
