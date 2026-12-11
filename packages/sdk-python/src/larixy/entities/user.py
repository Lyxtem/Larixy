# SPDX-License-Identifier: Apache-2.0
"""The User entity. Mirrors ``entities/user.ts``."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from .base import BaseEntity

if TYPE_CHECKING:
    from .channel import Channel
    from .message import Message, MessageSendOptions


class User(BaseEntity):
    @property
    def username(self) -> str:
        return str(self.raw.get("username", ""))

    @property
    def bot(self) -> bool:
        return bool(self.raw.get("bot", False))

    @property
    def mention(self) -> str:
        return f"<@{self.id}>"

    def __str__(self) -> str:
        return self.mention

    async def create_dm(self) -> "Channel":
        """Open (or fetch) the DM channel with this user."""
        from .channel import Channel

        raw = await self._client.rest.users.create_dm(self.id)
        channel = Channel(self._client, raw)
        if self._client.cache_enabled:
            self._client.cache.channels[channel.id] = channel
        return channel

    async def send(self, options: "MessageSendOptions") -> "Message":
        channel = await self.create_dm()
        return await channel.send(options)
