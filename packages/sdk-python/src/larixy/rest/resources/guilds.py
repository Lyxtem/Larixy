# SPDX-License-Identifier: Apache-2.0
"""Guilds, members, roles, bans, emojis and stickers.

Mirrors ``resources/guilds.ts`` in the TypeScript SDK.
"""

from __future__ import annotations

from typing import Any, Optional

from ...types import Snowflake
from ..transport import RestTransport


class GuildsResource:
    def __init__(self, transport: RestTransport) -> None:
        self._transport = transport

    async def get(self, guild_id: Snowflake) -> dict[str, Any]:
        return await self._transport.request("GET", f"/guilds/{guild_id}")

    async def list_mine(self) -> list[dict[str, Any]]:
        return await self._transport.request("GET", "/users/@me/guilds")

    async def create(self, body: dict[str, Any]) -> dict[str, Any]:
        return await self._transport.request("POST", "/guilds", json=body)

    async def update(
        self, guild_id: Snowflake, body: dict[str, Any], *, reason: Optional[str] = None
    ) -> dict[str, Any]:
        return await self._transport.request(
            "PATCH", f"/guilds/{guild_id}", json=body, reason=reason
        )

    async def delete(self, guild_id: Snowflake, body: dict[str, Any]) -> Any:
        return await self._transport.request(
            "POST", f"/guilds/{guild_id}/delete", json=body
        )

    async def leave(self, guild_id: Snowflake) -> Any:
        return await self._transport.request("DELETE", f"/users/@me/guilds/{guild_id}")

    # --- channels --------------------------------------------------------

    async def list_channels(self, guild_id: Snowflake) -> list[dict[str, Any]]:
        return await self._transport.request("GET", f"/guilds/{guild_id}/channels")

    async def create_channel(
        self, guild_id: Snowflake, body: dict[str, Any], *, reason: Optional[str] = None
    ) -> dict[str, Any]:
        return await self._transport.request(
            "POST", f"/guilds/{guild_id}/channels", json=body, reason=reason
        )

    # --- members ---------------------------------------------------------

    async def get_member(
        self, guild_id: Snowflake, user_id: Snowflake
    ) -> dict[str, Any]:
        return await self._transport.request(
            "GET", f"/guilds/{guild_id}/members/{user_id}"
        )

    async def list_members(self, guild_id: Snowflake, **query: Any) -> list[dict[str, Any]]:
        return await self._transport.request(
            "GET", f"/guilds/{guild_id}/members", query=query
        )

    async def search_members(
        self, guild_id: Snowflake, body: dict[str, Any]
    ) -> list[dict[str, Any]]:
        return await self._transport.request(
            "POST", f"/guilds/{guild_id}/members-search", json=body
        )

    async def update_member(
        self,
        guild_id: Snowflake,
        user_id: Snowflake,
        body: dict[str, Any],
        *,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        return await self._transport.request(
            "PATCH", f"/guilds/{guild_id}/members/{user_id}", json=body, reason=reason
        )

    async def update_current_member(
        self, guild_id: Snowflake, body: dict[str, Any]
    ) -> dict[str, Any]:
        return await self._transport.request(
            "PATCH", f"/guilds/{guild_id}/members/@me", json=body
        )

    async def kick(
        self, guild_id: Snowflake, user_id: Snowflake, *, reason: Optional[str] = None
    ) -> Any:
        return await self._transport.request(
            "DELETE", f"/guilds/{guild_id}/members/{user_id}", reason=reason
        )

    async def add_member_role(
        self,
        guild_id: Snowflake,
        user_id: Snowflake,
        role_id: Snowflake,
        *,
        reason: Optional[str] = None,
    ) -> Any:
        return await self._transport.request(
            "PUT",
            f"/guilds/{guild_id}/members/{user_id}/roles/{role_id}",
            reason=reason,
        )

    async def remove_member_role(
        self,
        guild_id: Snowflake,
        user_id: Snowflake,
        role_id: Snowflake,
        *,
        reason: Optional[str] = None,
    ) -> Any:
        return await self._transport.request(
            "DELETE",
            f"/guilds/{guild_id}/members/{user_id}/roles/{role_id}",
            reason=reason,
        )

    # --- bans ------------------------------------------------------------

    async def list_bans(self, guild_id: Snowflake) -> list[dict[str, Any]]:
        return await self._transport.request("GET", f"/guilds/{guild_id}/bans")

    async def get_ban(self, guild_id: Snowflake, user_id: Snowflake) -> dict[str, Any]:
        return await self._transport.request(
            "GET", f"/guilds/{guild_id}/bans/{user_id}"
        )

    async def ban(
        self,
        guild_id: Snowflake,
        user_id: Snowflake,
        body: Optional[dict[str, Any]] = None,
        *,
        reason: Optional[str] = None,
    ) -> Any:
        return await self._transport.request(
            "PUT",
            f"/guilds/{guild_id}/bans/{user_id}",
            json=body or {},
            reason=reason,
        )

    async def unban(
        self, guild_id: Snowflake, user_id: Snowflake, *, reason: Optional[str] = None
    ) -> Any:
        return await self._transport.request(
            "DELETE", f"/guilds/{guild_id}/bans/{user_id}", reason=reason
        )

    # --- roles -----------------------------------------------------------

    async def list_roles(self, guild_id: Snowflake) -> list[dict[str, Any]]:
        return await self._transport.request("GET", f"/guilds/{guild_id}/roles")

    async def create_role(
        self, guild_id: Snowflake, body: dict[str, Any], *, reason: Optional[str] = None
    ) -> dict[str, Any]:
        return await self._transport.request(
            "POST", f"/guilds/{guild_id}/roles", json=body, reason=reason
        )

    async def update_role(
        self,
        guild_id: Snowflake,
        role_id: Snowflake,
        body: dict[str, Any],
        *,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        return await self._transport.request(
            "PATCH", f"/guilds/{guild_id}/roles/{role_id}", json=body, reason=reason
        )

    async def delete_role(
        self, guild_id: Snowflake, role_id: Snowflake, *, reason: Optional[str] = None
    ) -> Any:
        return await self._transport.request(
            "DELETE", f"/guilds/{guild_id}/roles/{role_id}", reason=reason
        )

    async def update_role_positions(
        self, guild_id: Snowflake, body: Any, *, reason: Optional[str] = None
    ) -> Any:
        return await self._transport.request(
            "PATCH", f"/guilds/{guild_id}/roles", json=body, reason=reason
        )

    # --- emojis & stickers -------------------------------------------------

    async def list_emojis(self, guild_id: Snowflake) -> list[dict[str, Any]]:
        return await self._transport.request("GET", f"/guilds/{guild_id}/emojis")

    async def create_emoji(
        self, guild_id: Snowflake, body: dict[str, Any], *, reason: Optional[str] = None
    ) -> dict[str, Any]:
        return await self._transport.request(
            "POST", f"/guilds/{guild_id}/emojis", json=body, reason=reason
        )

    async def update_emoji(
        self,
        guild_id: Snowflake,
        emoji_id: Snowflake,
        body: dict[str, Any],
        *,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        return await self._transport.request(
            "PATCH", f"/guilds/{guild_id}/emojis/{emoji_id}", json=body, reason=reason
        )

    async def delete_emoji(
        self, guild_id: Snowflake, emoji_id: Snowflake, *, reason: Optional[str] = None
    ) -> Any:
        return await self._transport.request(
            "DELETE", f"/guilds/{guild_id}/emojis/{emoji_id}", reason=reason
        )

    async def list_stickers(self, guild_id: Snowflake) -> list[dict[str, Any]]:
        return await self._transport.request("GET", f"/guilds/{guild_id}/stickers")

    async def create_sticker(
        self, guild_id: Snowflake, body: dict[str, Any], *, reason: Optional[str] = None
    ) -> dict[str, Any]:
        return await self._transport.request(
            "POST", f"/guilds/{guild_id}/stickers", json=body, reason=reason
        )

    async def update_sticker(
        self,
        guild_id: Snowflake,
        sticker_id: Snowflake,
        body: dict[str, Any],
        *,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        return await self._transport.request(
            "PATCH", f"/guilds/{guild_id}/stickers/{sticker_id}", json=body, reason=reason
        )

    async def delete_sticker(
        self, guild_id: Snowflake, sticker_id: Snowflake, *, reason: Optional[str] = None
    ) -> Any:
        return await self._transport.request(
            "DELETE", f"/guilds/{guild_id}/stickers/{sticker_id}", reason=reason
        )

    # --- misc --------------------------------------------------------------

    async def list_invites(self, guild_id: Snowflake) -> list[dict[str, Any]]:
        return await self._transport.request("GET", f"/guilds/{guild_id}/invites")

    async def list_webhooks(self, guild_id: Snowflake) -> list[dict[str, Any]]:
        return await self._transport.request("GET", f"/guilds/{guild_id}/webhooks")

    async def list_audit_logs(self, guild_id: Snowflake, **query: Any) -> list[dict[str, Any]]:
        return await self._transport.request(
            "GET", f"/guilds/{guild_id}/audit-logs", query=query
        )

    async def get_vanity_url(self, guild_id: Snowflake) -> dict[str, Any]:
        return await self._transport.request("GET", f"/guilds/{guild_id}/vanity-url")

    async def update_vanity_url(
        self, guild_id: Snowflake, body: dict[str, Any]
    ) -> dict[str, Any]:
        return await self._transport.request(
            "PATCH", f"/guilds/{guild_id}/vanity-url", json=body
        )
