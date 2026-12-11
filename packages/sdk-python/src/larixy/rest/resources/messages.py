# SPDX-License-Identifier: Apache-2.0
"""Messages, reactions and pins. Mirrors ``resources/messages.ts``.

Bodies are plain dicts; builders (embeds, components) are serialized by
the helpers in :mod:`larixy.entities.message` before they reach here, or
you can pass pre-serialized dicts yourself.
"""

from __future__ import annotations

import json
import urllib.parse
from typing import Any, Optional

from ...builders.components import components_to_json
from ...builders.embed import embed_to_json
from ...errors import LarixyAPIError
from ...types import Snowflake
from ..transport import RestTransport
from ..uploads import AttachmentUploader, FileInput


def serialize_message_body(body: dict[str, Any]) -> dict[str, Any]:
    """Turn builder objects in a send/edit body into wire dicts."""
    out = dict(body)
    embeds = out.get("embeds")
    if embeds is not None:
        out["embeds"] = [embed_to_json(e) for e in embeds]
    components = out.get("components")
    if components is not None:
        out["components"] = components_to_json(components)
    return out


class MessagesResource:
    def __init__(self, transport: RestTransport) -> None:
        self._transport = transport
        self._uploader = AttachmentUploader(transport)

    async def send(
        self,
        channel_id: Snowflake,
        body: dict[str, Any],
        *,
        files: Optional[list[FileInput]] = None,
    ) -> dict[str, Any]:
        """Send a message. With ``files``, the bytes go through the
        presigned upload flow first; if the instance has that feature off,
        the send falls back to a direct multipart message."""
        body = serialize_message_body(body)
        if not files:
            return await self._transport.request(
                "POST", f"/channels/{channel_id}/messages", json=body
            )
        try:
            attachments = await self._uploader.upload(channel_id, files)
            return await self._transport.request(
                "POST",
                f"/channels/{channel_id}/messages",
                json={**body, "attachments": [*(body.get("attachments") or []), *attachments]},
            )
        except LarixyAPIError as error:
            if error.code == "FEATURE_TEMPORARILY_DISABLED":
                return await self._send_multipart(channel_id, body, files)
            raise

    async def _send_multipart(
        self, channel_id: Snowflake, body: dict[str, Any], files: list[FileInput]
    ) -> dict[str, Any]:
        form_files = {
            f"files[{index}]": (
                file.name,
                file.data,
                file.content_type or "application/octet-stream",
            )
            for index, file in enumerate(files)
        }
        return await self._transport.request(
            "POST",
            f"/channels/{channel_id}/messages",
            form={"payload_json": json.dumps(body)},
            files=form_files,
        )

    async def get(self, channel_id: Snowflake, message_id: Snowflake) -> dict[str, Any]:
        return await self._transport.request(
            "GET", f"/channels/{channel_id}/messages/{message_id}"
        )

    async def list(
        self, channel_id: Snowflake, **query: Any
    ) -> list[dict[str, Any]]:
        return await self._transport.request(
            "GET", f"/channels/{channel_id}/messages", query=query
        )

    async def edit(
        self,
        channel_id: Snowflake,
        message_id: Snowflake,
        body: dict[str, Any],
        *,
        files: Optional[list[FileInput]] = None,
    ) -> dict[str, Any]:
        body = serialize_message_body(body)
        if files:
            attachments = await self._uploader.upload(channel_id, files)
            body = {
                **body,
                "attachments": [*(body.get("attachments") or []), *attachments],
            }
        return await self._transport.request(
            "PATCH", f"/channels/{channel_id}/messages/{message_id}", json=body
        )

    async def delete(
        self, channel_id: Snowflake, message_id: Snowflake, *, reason: Optional[str] = None
    ) -> Any:
        return await self._transport.request(
            "DELETE", f"/channels/{channel_id}/messages/{message_id}", reason=reason
        )

    async def bulk_delete(
        self, channel_id: Snowflake, message_ids: list[Snowflake]
    ) -> Any:
        return await self._transport.request(
            "POST",
            f"/channels/{channel_id}/messages/bulk-delete",
            json={"messages": list(message_ids)},
        )

    async def crosspost(
        self, channel_id: Snowflake, message_id: Snowflake
    ) -> dict[str, Any]:
        return await self._transport.request(
            "POST", f"/channels/{channel_id}/messages/{message_id}/crosspost"
        )

    # --- pins ----------------------------------------------------------

    async def pin(
        self, channel_id: Snowflake, message_id: Snowflake, *, reason: Optional[str] = None
    ) -> Any:
        # The API pins with PUT /channels/{id}/pins/{message_id}.
        return await self._transport.request(
            "PUT", f"/channels/{channel_id}/pins/{message_id}", reason=reason
        )

    async def unpin(
        self, channel_id: Snowflake, message_id: Snowflake, *, reason: Optional[str] = None
    ) -> Any:
        return await self._transport.request(
            "DELETE", f"/channels/{channel_id}/pins/{message_id}", reason=reason
        )

    async def list_pinned(self, channel_id: Snowflake) -> list[dict[str, Any]]:
        return await self._transport.request(
            "GET", f"/channels/{channel_id}/messages/pins"
        )

    # --- reactions -----------------------------------------------------

    async def add_reaction(
        self, channel_id: Snowflake, message_id: Snowflake, emoji: str
    ) -> Any:
        """Add the bot's own reaction. Emoji: a unicode emoji or
        ``name:id`` for a custom emoji."""
        encoded = urllib.parse.quote(emoji, safe="")
        return await self._transport.request(
            "PUT", f"/channels/{channel_id}/messages/{message_id}/reactions/{encoded}/@me"
        )

    async def remove_own_reaction(
        self, channel_id: Snowflake, message_id: Snowflake, emoji: str
    ) -> Any:
        encoded = urllib.parse.quote(emoji, safe="")
        return await self._transport.request(
            "DELETE", f"/channels/{channel_id}/messages/{message_id}/reactions/{encoded}/@me"
        )

    async def remove_reaction(
        self, channel_id: Snowflake, message_id: Snowflake, emoji: str, user_id: Snowflake
    ) -> Any:
        encoded = urllib.parse.quote(emoji, safe="")
        return await self._transport.request(
            "DELETE",
            f"/channels/{channel_id}/messages/{message_id}/reactions/{encoded}/{user_id}",
        )

    async def remove_all_reactions(
        self, channel_id: Snowflake, message_id: Snowflake
    ) -> Any:
        return await self._transport.request(
            "DELETE", f"/channels/{channel_id}/messages/{message_id}/reactions"
        )

    async def remove_all_reactions_for_emoji(
        self, channel_id: Snowflake, message_id: Snowflake, emoji: str
    ) -> Any:
        encoded = urllib.parse.quote(emoji, safe="")
        return await self._transport.request(
            "DELETE", f"/channels/{channel_id}/messages/{message_id}/reactions/{encoded}"
        )

    async def list_reaction_users(
        self, channel_id: Snowflake, message_id: Snowflake, emoji: str, **query: Any
    ) -> list[dict[str, Any]]:
        encoded = urllib.parse.quote(emoji, safe="")
        return await self._transport.request(
            "GET",
            f"/channels/{channel_id}/messages/{message_id}/reactions/{encoded}",
            query=query,
        )
