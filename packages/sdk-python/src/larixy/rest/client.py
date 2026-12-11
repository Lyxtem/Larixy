# SPDX-License-Identifier: Apache-2.0
"""The REST client: one resource namespace per area, a rate-limit-aware
transport underneath, and a ``request`` escape hatch for routes without a
dedicated method yet. Mirrors ``rest/client.ts``."""

from __future__ import annotations

from typing import Any, Optional

import httpx

from .resources import (
    ChannelsResource,
    DiscoveryResource,
    GuildsResource,
    InteractionsResource,
    InvitesResource,
    MessagesResource,
    UsersResource,
    WebhooksResource,
)
from .transport import RestTransport


class RESTClient:
    def __init__(
        self,
        *,
        token: str,
        origin: Optional[str] = None,
        base_url: Optional[str] = None,
        user_agent: Optional[str] = None,
        max_rate_limit_retries: int = 5,
        max_server_retries: int = 2,
        http_transport: Optional[httpx.AsyncBaseTransport] = None,
    ) -> None:
        self.transport = RestTransport(
            token=token,
            origin=origin,
            base_url=base_url,
            user_agent=user_agent,
            max_rate_limit_retries=max_rate_limit_retries,
            max_server_retries=max_server_retries,
            http_transport=http_transport,
        )
        self.users = UsersResource(self.transport)
        self.guilds = GuildsResource(self.transport)
        self.channels = ChannelsResource(self.transport)
        self.messages = MessagesResource(self.transport)
        self.invites = InvitesResource(self.transport)
        self.webhooks = WebhooksResource(self.transport)
        self.discovery = DiscoveryResource(self.transport)
        self.interactions = InteractionsResource(self.transport)

    async def request(self, method: str, path: str, **kwargs: Any) -> Any:
        """Escape hatch: any route, with the transport's full behavior."""
        return await self.transport.request(method, path, **kwargs)

    async def get_gateway_bot(self) -> dict[str, Any]:
        """Gateway connection info for bots (URL plus session limits)."""
        return await self.transport.request("GET", "/gateway/bot")

    async def close(self) -> None:
        await self.transport.close()
