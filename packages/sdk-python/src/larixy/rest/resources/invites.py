# SPDX-License-Identifier: Apache-2.0
"""Invites. Mirrors ``resources/invites.ts`` in the TypeScript SDK."""

from __future__ import annotations

from typing import Any, Optional

from ...types import Snowflake
from ..transport import RestTransport


class InvitesResource:
    def __init__(self, transport: RestTransport) -> None:
        self._transport = transport

    async def get(self, code: str) -> dict[str, Any]:
        return await self._transport.request("GET", f"/invites/{code}")

    async def delete(self, code: str, *, reason: Optional[str] = None) -> Any:
        return await self._transport.request("DELETE", f"/invites/{code}", reason=reason)

    async def accept(self, code: str) -> dict[str, Any]:
        return await self._transport.request("POST", f"/invites/{code}")

    async def create_for_channel(
        self, channel_id: Snowflake, body: Optional[dict[str, Any]] = None
    ) -> dict[str, Any]:
        return await self._transport.request(
            "POST", f"/channels/{channel_id}/invites", json=body or {}
        )

    async def list_for_channel(self, channel_id: Snowflake) -> list[dict[str, Any]]:
        return await self._transport.request("GET", f"/channels/{channel_id}/invites")
