# SPDX-License-Identifier: Apache-2.0
"""Channels, their permission overwrites, and threads.

Mirrors ``resources/channels.ts`` in the TypeScript SDK.
"""

from __future__ import annotations

from typing import Any, Optional

from ...types import Snowflake
from ..transport import RestTransport


class ChannelsResource:
    def __init__(self, transport: RestTransport) -> None:
        self._transport = transport

    async def get(self, channel_id: Snowflake) -> dict[str, Any]:
        return await self._transport.request("GET", f"/channels/{channel_id}")

    async def update(
        self, channel_id: Snowflake, body: dict[str, Any], *, reason: Optional[str] = None
    ) -> dict[str, Any]:
        return await self._transport.request(
            "PATCH", f"/channels/{channel_id}", json=body, reason=reason
        )

    async def delete(
        self, channel_id: Snowflake, *, reason: Optional[str] = None
    ) -> Any:
        return await self._transport.request(
            "DELETE", f"/channels/{channel_id}", reason=reason
        )

    async def update_positions(
        self, guild_id: Snowflake, body: Any, *, reason: Optional[str] = None
    ) -> Any:
        return await self._transport.request(
            "PATCH", f"/guilds/{guild_id}/channels", json=body, reason=reason
        )

    async def set_permission_overwrite(
        self,
        channel_id: Snowflake,
        overwrite_id: Snowflake,
        body: dict[str, Any],
        *,
        reason: Optional[str] = None,
    ) -> Any:
        return await self._transport.request(
            "PUT",
            f"/channels/{channel_id}/permissions/{overwrite_id}",
            json=body,
            reason=reason,
        )

    async def delete_permission_overwrite(
        self, channel_id: Snowflake, overwrite_id: Snowflake, *, reason: Optional[str] = None
    ) -> Any:
        return await self._transport.request(
            "DELETE",
            f"/channels/{channel_id}/permissions/{overwrite_id}",
            reason=reason,
        )

    async def indicate_typing(self, channel_id: Snowflake) -> Any:
        """Show the typing indicator in a channel (lasts a few seconds)."""
        return await self._transport.request("POST", f"/channels/{channel_id}/typing")

    # --- threads -----------------------------------------------------------

    async def start_thread(
        self, channel_id: Snowflake, body: dict[str, Any], *, reason: Optional[str] = None
    ) -> dict[str, Any]:
        return await self._transport.request(
            "POST", f"/channels/{channel_id}/threads", json=body, reason=reason
        )

    async def start_thread_from_message(
        self,
        channel_id: Snowflake,
        message_id: Snowflake,
        body: dict[str, Any],
        *,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        return await self._transport.request(
            "POST",
            f"/channels/{channel_id}/messages/{message_id}/threads",
            json=body,
            reason=reason,
        )

    async def join_thread(self, channel_id: Snowflake) -> Any:
        return await self._transport.request(
            "PUT", f"/channels/{channel_id}/thread-members/@me"
        )

    async def leave_thread(self, channel_id: Snowflake) -> Any:
        return await self._transport.request(
            "DELETE", f"/channels/{channel_id}/thread-members/@me"
        )

    async def add_thread_member(self, channel_id: Snowflake, user_id: Snowflake) -> Any:
        return await self._transport.request(
            "PUT", f"/channels/{channel_id}/thread-members/{user_id}"
        )

    async def remove_thread_member(self, channel_id: Snowflake, user_id: Snowflake) -> Any:
        return await self._transport.request(
            "DELETE", f"/channels/{channel_id}/thread-members/{user_id}"
        )

    async def get_thread_member(
        self, channel_id: Snowflake, user_id: Snowflake
    ) -> dict[str, Any]:
        return await self._transport.request(
            "GET", f"/channels/{channel_id}/thread-members/{user_id}"
        )

    async def list_thread_members(self, channel_id: Snowflake) -> list[dict[str, Any]]:
        return await self._transport.request(
            "GET", f"/channels/{channel_id}/thread-members"
        )

    async def list_guild_active_threads(self, guild_id: Snowflake) -> dict[str, Any]:
        return await self._transport.request("GET", f"/guilds/{guild_id}/threads/active")

    async def list_public_archived_threads(
        self, channel_id: Snowflake
    ) -> dict[str, Any]:
        return await self._transport.request(
            "GET", f"/channels/{channel_id}/threads/archived/public"
        )

    async def list_private_archived_threads(
        self, channel_id: Snowflake
    ) -> dict[str, Any]:
        return await self._transport.request(
            "GET", f"/channels/{channel_id}/threads/archived/private"
        )

    async def list_joined_private_archived_threads(
        self, channel_id: Snowflake
    ) -> dict[str, Any]:
        return await self._transport.request(
            "GET", f"/channels/{channel_id}/users/@me/threads/archived/private"
        )
