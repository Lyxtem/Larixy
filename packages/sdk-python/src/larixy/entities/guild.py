# SPDX-License-Identifier: Apache-2.0
"""The Guild entity. Mirrors ``entities/guild.ts``."""

from __future__ import annotations

from typing import Optional

from ..types import GuildFeature, Snowflake
from .base import BaseEntity
from .channel import Channel
from .member import GuildMember
from .role import Role


class Guild(BaseEntity):
    #: True when the guild is only an unavailable stub (outage), set by the client.
    unavailable: bool = False

    @property
    def name(self) -> str:
        return str(self.raw.get("name", ""))

    @property
    def owner_id(self) -> Optional[Snowflake]:
        owner_id = self.raw.get("owner_id")
        return str(owner_id) if owner_id else None

    @property
    def member_count(self) -> Optional[int]:
        count = self.raw.get("member_count")
        return int(count) if count is not None else None

    @property
    def icon(self) -> Optional[str]:
        icon = self.raw.get("icon")
        return str(icon) if icon else None

    @property
    def features(self) -> list[str]:
        """The guild's feature strings (see ``GuildFeature``), in no
        fixed order. A copy: mutating it does not touch ``raw``."""
        return [str(feature) for feature in self.raw.get("features") or []]

    def has_feature(self, feature: GuildFeature | str) -> bool:
        return str(feature) in self.features

    @property
    def verified(self) -> bool:
        """True when the guild has verified status (Verify program)."""
        return self.has_feature(GuildFeature.VERIFIED)

    @property
    def partnered(self) -> bool:
        """True when the guild has partnered status (Partner program)."""
        return self.has_feature(GuildFeature.PARTNERED)

    @property
    def discoverable(self) -> bool:
        """True when the guild is listed in discovery."""
        return self.has_feature(GuildFeature.DISCOVERABLE)

    @property
    def vanity_url_code(self) -> Optional[str]:
        """The guild's custom invite code, when it has one."""
        code = self.raw.get("vanity_url_code")
        return str(code) if code else None

    @property
    def badge_ids(self) -> list[Snowflake]:
        """Custom guild badge ids, in no fixed order."""
        return [str(badge_id) for badge_id in self.raw.get("badge_ids") or []]

    @property
    def channels(self) -> list[Channel]:
        return [
            channel
            for channel in self._client.cache.channels.values()
            if channel.guild_id == self.id
        ]

    @property
    def roles(self) -> list[Role]:
        role_map = self._client.cache.roles.get(self.id, {})
        return list(role_map.values())

    @property
    def members(self) -> list[GuildMember]:
        member_map = self._client.cache.members.get(self.id, {})
        return list(member_map.values())

    @property
    def everyone_role(self) -> Optional[Role]:
        # The @everyone role shares the guild's id.
        return self._client.cache.roles.get(self.id, {}).get(self.id)

    async def fetch_channels(self) -> list[Channel]:
        raws = await self._client.rest.guilds.list_channels(self.id)
        channels = [Channel(self._client, raw) for raw in raws]
        if self._client.cache_enabled:
            for channel in channels:
                self._client.cache.channels[channel.id] = channel
        return channels

    async def fetch_roles(self) -> list[Role]:
        raws = await self._client.rest.guilds.list_roles(self.id)
        roles = [Role(self._client, raw, self.id) for raw in raws]
        if self._client.cache_enabled:
            self._client.cache.set_roles(self.id, roles)
        return roles

    async def fetch_member(self, user_id: Snowflake) -> GuildMember:
        raw = await self._client.rest.guilds.get_member(self.id, user_id)
        member = GuildMember(self._client, raw, self.id)
        if self._client.cache_enabled:
            self._client.cache.set_member(member)
        return member

    async def leave(self) -> None:
        await self._client.rest.guilds.leave(self.id)
