# SPDX-License-Identifier: Apache-2.0
"""The entity cache fed by gateway events. Mirrors ``cache.ts``."""

from __future__ import annotations

from .entities.channel import Channel
from .entities.guild import Guild
from .entities.member import GuildMember
from .entities.role import Role
from .entities.user import User
from .types import Snowflake


class ClientCache:
    """Plain dicts, keyed by snowflake. ``roles`` and ``members`` are
    nested per guild: ``roles[guild_id][role_id]``."""

    def __init__(self) -> None:
        self.guilds: dict[Snowflake, Guild] = {}
        self.channels: dict[Snowflake, Channel] = {}
        self.users: dict[Snowflake, User] = {}
        self.roles: dict[Snowflake, dict[Snowflake, Role]] = {}
        self.members: dict[Snowflake, dict[Snowflake, GuildMember]] = {}

    def set_roles(self, guild_id: Snowflake, roles: list[Role]) -> None:
        self.roles[guild_id] = {role.id: role for role in roles}

    def set_member(self, member: GuildMember) -> None:
        self.members.setdefault(member.guild_id, {})[member.user_id] = member

    def remove_member(self, guild_id: Snowflake, user_id: Snowflake) -> None:
        guild_members = self.members.get(guild_id)
        if guild_members is not None:
            guild_members.pop(user_id, None)

    def clear(self) -> None:
        self.guilds.clear()
        self.channels.clear()
        self.users.clear()
        self.roles.clear()
        self.members.clear()
