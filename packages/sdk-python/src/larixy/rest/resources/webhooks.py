# SPDX-License-Identifier: Apache-2.0
"""Webhooks. Mirrors ``resources/webhooks.ts`` in the TypeScript SDK."""

from __future__ import annotations

from typing import Any, Optional

from ...types import Snowflake
from ..transport import RestTransport
from .messages import serialize_message_body as _serialize


class WebhooksResource:
    def __init__(self, transport: RestTransport) -> None:
        self._transport = transport

    async def create(
        self, channel_id: Snowflake, body: dict[str, Any], *, reason: Optional[str] = None
    ) -> dict[str, Any]:
        return await self._transport.request(
            "POST", f"/channels/{channel_id}/webhooks", json=body, reason=reason
        )

    async def get(self, webhook_id: Snowflake) -> dict[str, Any]:
        return await self._transport.request("GET", f"/webhooks/{webhook_id}")

    async def update(
        self, webhook_id: Snowflake, body: dict[str, Any], *, reason: Optional[str] = None
    ) -> dict[str, Any]:
        return await self._transport.request(
            "PATCH", f"/webhooks/{webhook_id}", json=body, reason=reason
        )

    async def delete(self, webhook_id: Snowflake, *, reason: Optional[str] = None) -> Any:
        return await self._transport.request(
            "DELETE", f"/webhooks/{webhook_id}", reason=reason
        )

    async def list_for_channel(self, channel_id: Snowflake) -> list[dict[str, Any]]:
        return await self._transport.request("GET", f"/channels/{channel_id}/webhooks")

    async def execute(
        self, webhook_id: Snowflake, token: str, body: dict[str, Any]
    ) -> dict[str, Any]:
        """Post a message through the webhook (no bot auth; the webhook
        token is the credential)."""
        return await self._transport.request(
            "POST",
            f"/webhooks/{webhook_id}/{token}",
            json=_serialize(body),
            auth=False,
        )

    async def get_message(
        self, webhook_id: Snowflake, token: str, message_id: Snowflake
    ) -> dict[str, Any]:
        return await self._transport.request(
            "GET", f"/webhooks/{webhook_id}/{token}/messages/{message_id}", auth=False
        )

    async def edit_message(
        self, webhook_id: Snowflake, token: str, message_id: Snowflake, body: dict[str, Any]
    ) -> dict[str, Any]:
        return await self._transport.request(
            "PATCH",
            f"/webhooks/{webhook_id}/{token}/messages/{message_id}",
            json=_serialize(body),
            auth=False,
        )

    async def delete_message(
        self, webhook_id: Snowflake, token: str, message_id: Snowflake
    ) -> Any:
        return await self._transport.request(
            "DELETE",
            f"/webhooks/{webhook_id}/{token}/messages/{message_id}",
            auth=False,
        )
