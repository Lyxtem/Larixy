# SPDX-License-Identifier: Apache-2.0
"""Users and the bot account's own surface. Mirrors ``resources/users.ts``."""

from __future__ import annotations

from typing import Any, Optional

from ...types import Snowflake
from ..transport import RestTransport


class UsersResource:
    def __init__(self, transport: RestTransport) -> None:
        self._transport = transport

    async def get_current_user(self) -> dict[str, Any]:
        """The bot's own user object."""
        return await self._transport.request("GET", "/users/@me")

    async def get_user(self, user_id: Snowflake) -> dict[str, Any]:
        return await self._transport.request("GET", f"/users/{user_id}")

    async def get_user_profile(self, user_id: Snowflake) -> dict[str, Any]:
        return await self._transport.request("GET", f"/users/{user_id}/profile")

    async def update_current_user(self, body: dict[str, Any]) -> dict[str, Any]:
        return await self._transport.request("PATCH", "/users/@me", json=body)

    async def create_dm(self, recipient_id: Snowflake) -> dict[str, Any]:
        """Open (or fetch) the DM channel with a user."""
        return await self._transport.request(
            "POST", "/users/@me/channels", json={"recipient_id": recipient_id}
        )

    async def list_dms(self) -> list[dict[str, Any]]:
        return await self._transport.request("GET", "/users/@me/channels")

    async def list_applications(self) -> list[dict[str, Any]]:
        """Applications owned by the bot account (its developer apps)."""
        return await self._transport.request("GET", "/applications/@me")
