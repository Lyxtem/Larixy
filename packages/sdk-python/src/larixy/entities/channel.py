# SPDX-License-Identifier: Apache-2.0
"""The Channel entity. Mirrors ``entities/channel.ts``."""

from __future__ import annotations

from typing import Optional

from ..types import Snowflake
from .base import BaseEntity
from .message import Message, MessageSendOptions, normalize_send_options


class Channel(BaseEntity):
    @property
    def guild_id(self) -> Optional[Snowflake]:
        guild_id = self.raw.get("guild_id")
        return str(guild_id) if guild_id else None

    @property
    def name(self) -> Optional[str]:
        name = self.raw.get("name")
        return str(name) if name else None

    @property
    def type(self) -> int:
        """The raw channel type value, as the API numbers it."""
        return int(self.raw.get("type", 0))

    @property
    def topic(self) -> Optional[str]:
        topic = self.raw.get("topic")
        return str(topic) if topic else None

    @property
    def mention(self) -> str:
        return f"<#{self.id}>"

    def __str__(self) -> str:
        return self.mention

    async def send(self, options: MessageSendOptions) -> Message:
        """Send a message to this channel."""
        body = normalize_send_options(options)
        files = body.pop("files", None)
        sent = await self._client.rest.messages.send(self.id, body, files=files)
        return Message(self._client, sent)

    async def fetch_message(self, message_id: Snowflake) -> Message:
        fetched = await self._client.rest.messages.get(self.id, message_id)
        return Message(self._client, fetched)

    async def send_typing(self) -> None:
        """Show the typing indicator (lasts a few seconds)."""
        await self._client.rest.channels.indicate_typing(self.id)

    async def delete(self, *, reason: Optional[str] = None) -> None:
        await self._client.rest.channels.delete(self.id, reason=reason)
