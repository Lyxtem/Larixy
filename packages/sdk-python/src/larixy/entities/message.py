# SPDX-License-Identifier: Apache-2.0
"""The Message entity and the send/edit option normalization.

Mirrors ``entities/message.ts``. Send options accept a plain string, or a
dict whose ``embeds``/``components`` may hold builders.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Optional, Union

from ..types import Snowflake
from .base import BaseEntity
from .user import User

MessageSendOptions = Union[str, dict[str, Any]]
MessageEditOptions = Union[str, dict[str, Any]]


def normalize_send_options(options: MessageSendOptions) -> dict[str, Any]:
    if isinstance(options, str):
        return {"content": options}
    return dict(options)


def normalize_edit_options(options: MessageEditOptions) -> dict[str, Any]:
    if isinstance(options, str):
        return {"content": options}
    return dict(options)


def _parse_timestamp(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


class Message(BaseEntity):
    @property
    def channel_id(self) -> Snowflake:
        return str(self.raw.get("channel_id", ""))

    @property
    def guild_id(self) -> Optional[Snowflake]:
        guild_id = self.raw.get("guild_id")
        return str(guild_id) if guild_id else None

    @property
    def content(self) -> str:
        content = self.raw.get("content")
        return content if isinstance(content, str) else ""

    @property
    def author_id(self) -> Optional[Snowflake]:
        author = self.raw.get("author")
        if isinstance(author, dict) and author.get("id"):
            return str(author["id"])
        return None

    @property
    def author(self) -> Optional[User]:
        author = self.raw.get("author")
        if not isinstance(author, dict):
            return None
        user = User(self._client, author)
        if self._client.cache_enabled:
            self._client.cache.users[user.id] = user
        return user

    @property
    def embeds(self) -> list[dict[str, Any]]:
        return list(self.raw.get("embeds") or [])

    @property
    def components(self) -> list[dict[str, Any]]:
        return list(self.raw.get("components") or [])

    @property
    def flags(self) -> int:
        return int(self.raw.get("flags") or 0)

    @property
    def created_at(self) -> Optional[datetime]:
        return _parse_timestamp(self.raw.get("timestamp"))

    @property
    def edited_at(self) -> Optional[datetime]:
        return _parse_timestamp(self.raw.get("edited_timestamp"))

    @property
    def url(self) -> str:
        if self.guild_id:
            return f"https://larixy.xyz/channels/{self.guild_id}/{self.channel_id}/{self.id}"
        return f"https://larixy.xyz/channels/@me/{self.channel_id}/{self.id}"

    async def reply(self, options: MessageSendOptions) -> "Message":
        """Reply to this message in its channel."""
        body = normalize_send_options(options)
        body["message_reference"] = {
            "message_id": self.id,
            "channel_id": self.channel_id,
            "guild_id": self.guild_id,
        }
        files = body.pop("files", None)
        sent = await self._client.rest.messages.send(self.channel_id, body, files=files)
        return Message(self._client, sent)

    async def edit(self, options: MessageEditOptions) -> "Message":
        body = normalize_edit_options(options)
        files = body.pop("files", None)
        edited = await self._client.rest.messages.edit(
            self.channel_id, self.id, body, files=files
        )
        return Message(self._client, edited)

    async def delete(self, *, reason: Optional[str] = None) -> None:
        await self._client.rest.messages.delete(self.channel_id, self.id, reason=reason)

    async def react(self, emoji: str) -> None:
        """Add the bot's reaction. Emoji: a unicode emoji or ``name:id``."""
        await self._client.rest.messages.add_reaction(self.channel_id, self.id, emoji)

    async def unreact(self, emoji: str) -> None:
        await self._client.rest.messages.remove_own_reaction(self.channel_id, self.id, emoji)

    async def pin(self, *, reason: Optional[str] = None) -> None:
        await self._client.rest.messages.pin(self.channel_id, self.id, reason=reason)

    async def unpin(self, *, reason: Optional[str] = None) -> None:
        await self._client.rest.messages.unpin(self.channel_id, self.id, reason=reason)

    async def crosspost(self) -> "Message":
        posted = await self._client.rest.messages.crosspost(self.channel_id, self.id)
        return Message(self._client, posted)
