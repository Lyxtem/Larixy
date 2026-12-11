# SPDX-License-Identifier: Apache-2.0
"""Guild discovery. Mirrors ``resources/discovery.ts`` in the TypeScript SDK."""

from __future__ import annotations

from typing import Any

from ...types import Snowflake
from ..transport import RestTransport


class DiscoveryResource:
    def __init__(self, transport: RestTransport) -> None:
        self._transport = transport

    async def search_guilds(self, **query: Any) -> dict[str, Any]:
        return await self._transport.request("GET", "/discovery/guilds", query=query)

    async def list_categories(self) -> list[dict[str, Any]]:
        return await self._transport.request("GET", "/discovery/categories")

    async def get_status(self, guild_id: Snowflake) -> dict[str, Any]:
        return await self._transport.request("GET", f"/guilds/{guild_id}/discovery")

    async def apply(self, guild_id: Snowflake, body: dict[str, Any]) -> dict[str, Any]:
        return await self._transport.request(
            "POST", f"/guilds/{guild_id}/discovery", json=body
        )

    async def edit_application(
        self, guild_id: Snowflake, body: dict[str, Any]
    ) -> dict[str, Any]:
        return await self._transport.request(
            "PATCH", f"/guilds/{guild_id}/discovery", json=body
        )

    async def withdraw_application(self, guild_id: Snowflake) -> Any:
        return await self._transport.request("DELETE", f"/guilds/{guild_id}/discovery")
