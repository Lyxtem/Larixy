# SPDX-License-Identifier: Apache-2.0
"""Interaction responses (Components V2).

There is no equivalent resource in the TypeScript SDK snapshot this
package was mirrored from; these routes follow the interaction model the
Larixy API implements:

- An interaction arrives over the gateway as INTERACTION_CREATE and takes
  exactly one initial answer through the callback route. There is no
  shorter deadline: the answer can arrive at any point while the token
  lives (verified against main ``a1257cc``).
- The interaction token is the credential for the callback and follow-up
  routes (no bot token needed) and stays valid for 15 minutes.
- Callback types: 4 new message, 5 deferred message, 6 deferred update,
  7 update the originating message, 9 open a modal. A modal submit cannot
  be answered with another modal.
- The EPHEMERAL message flag (1 << 6) makes an answer visible only to the
  user who interacted.

See NOTES.md for the provenance of each route.
"""

from __future__ import annotations

from typing import Any, Optional

from ...builders.components import components_to_json
from ...builders.embed import embed_to_json
from ...builders.modal import ModalBuilder, modal_to_json
from ...types import InteractionCallbackType, MessageFlags, Snowflake
from ..transport import RestTransport


def build_message_data(
    *,
    content: Optional[str] = None,
    embeds: Optional[list[Any]] = None,
    components: Optional[list[Any]] = None,
    ephemeral: bool = False,
    tts: bool = False,
    flags: Optional[int] = None,
    allowed_mentions: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Assemble the ``data`` object of a message-shaped interaction answer."""
    data: dict[str, Any] = {}
    if content is not None:
        data["content"] = content
    if embeds is not None:
        data["embeds"] = [embed_to_json(e) for e in embeds]
    if components is not None:
        data["components"] = components_to_json(components)
    if tts:
        data["tts"] = True
    if allowed_mentions is not None:
        data["allowed_mentions"] = allowed_mentions
    final_flags = flags
    if ephemeral:
        final_flags = (final_flags or 0) | MessageFlags.EPHEMERAL
    if final_flags:
        data["flags"] = final_flags
    return data


class InteractionsResource:
    def __init__(self, transport: RestTransport) -> None:
        self._transport = transport

    async def callback(
        self,
        interaction_id: Snowflake,
        interaction_token: str,
        body: dict[str, Any],
        *,
        auth: bool = False,
    ) -> Any:
        """The first (and only) initial answer to an interaction."""
        return await self._transport.request(
            "POST",
            f"/interactions/{interaction_id}/{interaction_token}/callback",
            json=body,
            auth=auth,
        )

    async def respond_message(
        self,
        interaction_id: Snowflake,
        interaction_token: str,
        *,
        content: Optional[str] = None,
        embeds: Optional[list[Any]] = None,
        components: Optional[list[Any]] = None,
        ephemeral: bool = False,
        tts: bool = False,
        allowed_mentions: Optional[dict[str, Any]] = None,
    ) -> Any:
        """Callback type 4: answer with a new message."""
        return await self.callback(
            interaction_id,
            interaction_token,
            {
                "type": int(InteractionCallbackType.CHANNEL_MESSAGE_WITH_SOURCE),
                "data": build_message_data(
                    content=content,
                    embeds=embeds,
                    components=components,
                    ephemeral=ephemeral,
                    tts=tts,
                    allowed_mentions=allowed_mentions,
                ),
            },
        )

    async def defer(
        self,
        interaction_id: Snowflake,
        interaction_token: str,
    ) -> Any:
        """Callback type 5: acknowledge now, fill in @original later.
        A deferred answer carries no payload, so it cannot start out
        ephemeral."""
        return await self.callback(
            interaction_id,
            interaction_token,
            {"type": int(InteractionCallbackType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE)},
        )

    async def defer_update(
        self, interaction_id: Snowflake, interaction_token: str
    ) -> Any:
        """Callback type 6: acknowledge without touching the message the
        component lives on; edit it later through @original."""
        return await self.callback(
            interaction_id,
            interaction_token,
            {"type": int(InteractionCallbackType.DEFERRED_UPDATE_MESSAGE)},
        )

    async def update_message(
        self,
        interaction_id: Snowflake,
        interaction_token: str,
        *,
        content: Optional[str] = None,
        embeds: Optional[list[Any]] = None,
        components: Optional[list[Any]] = None,
        allowed_mentions: Optional[dict[str, Any]] = None,
    ) -> Any:
        """Callback type 7: edit, in place, the message the component
        lives on. Fields left as None are left unchanged by omission."""
        data = build_message_data(
            content=content,
            embeds=embeds,
            components=components,
            allowed_mentions=allowed_mentions,
        )
        return await self.callback(
            interaction_id,
            interaction_token,
            {"type": int(InteractionCallbackType.UPDATE_MESSAGE), "data": data},
        )

    async def show_modal(
        self,
        interaction_id: Snowflake,
        interaction_token: str,
        modal: Any,  # ModalBuilder | dict
    ) -> Any:
        """Callback type 9: open a modal for the user who interacted.
        Not valid for PING or MODAL_SUBMIT interactions."""
        return await self.callback(
            interaction_id,
            interaction_token,
            {
                "type": int(InteractionCallbackType.MODAL),
                "data": modal_to_json(modal),
            },
        )

    # --- follow-ups (inside the token's 15-minute window) ---------------

    async def edit_original(
        self,
        interaction_id: Snowflake,
        interaction_token: str,
        *,
        content: Optional[str] = None,
        embeds: Optional[list[Any]] = None,
        components: Optional[list[Any]] = None,
        allowed_mentions: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        """Edit the interaction's original answer."""
        data = build_message_data(
            content=content,
            embeds=embeds,
            components=components,
            allowed_mentions=allowed_mentions,
        )
        return await self._transport.request(
            "PATCH",
            f"/interactions/{interaction_id}/{interaction_token}/messages/@original",
            json=data,
            auth=False,
        )

    async def followup(
        self,
        interaction_id: Snowflake,
        interaction_token: str,
        *,
        content: Optional[str] = None,
        embeds: Optional[list[Any]] = None,
        components: Optional[list[Any]] = None,
        ephemeral: bool = False,
        allowed_mentions: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        """Send an additional message under the interaction token."""
        data = build_message_data(
            content=content,
            embeds=embeds,
            components=components,
            ephemeral=ephemeral,
            allowed_mentions=allowed_mentions,
        )
        return await self._transport.request(
            "POST",
            f"/interactions/{interaction_id}/{interaction_token}/followups",
            json=data,
            auth=False,
        )
