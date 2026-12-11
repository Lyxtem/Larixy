# SPDX-License-Identifier: Apache-2.0
"""The Interaction entity (Components V2).

Wraps one INTERACTION_CREATE payload and carries the response helpers:
:meth:`reply`, :meth:`defer`, :meth:`defer_update`, :meth:`update`,
:meth:`show_modal`, plus the follow-up surface (:meth:`edit_original`,
:meth:`followup`).

The initial answer is one-shot: calling any of
reply/defer/defer_update/update/show_modal twice raises. There is no
shorter deadline for it: the answer can go out at any point inside the
interaction token's 15-minute window (verified against main ``a1257cc``),
and the follow-up methods work inside the same window.
"""

from __future__ import annotations

from typing import Any, Optional

from ..builders.modal import ModalBuilder
from ..types import InteractionType, Snowflake
from .base import BaseEntity
from .member import GuildMember
from .message import Message
from .user import User


class AlreadyRespondedError(RuntimeError):
    """Raised when a second initial answer is attempted on one interaction."""


class Interaction(BaseEntity):
    def __init__(self, client: Any, raw: dict[str, Any]) -> None:
        super().__init__(client, raw)
        self._responded = False

    # --- payload accessors ------------------------------------------------

    @property
    def token(self) -> str:
        """The continuation token: the credential for every answer route."""
        return str(self.raw.get("token", ""))

    @property
    def type(self) -> int:
        return int(self.raw.get("type", 0))

    @property
    def application_id(self) -> Optional[Snowflake]:
        app_id = self.raw.get("application_id")
        return str(app_id) if app_id else None

    @property
    def guild_id(self) -> Optional[Snowflake]:
        guild_id = self.raw.get("guild_id")
        return str(guild_id) if guild_id else None

    @property
    def channel_id(self) -> Optional[Snowflake]:
        channel_id = self.raw.get("channel_id")
        return str(channel_id) if channel_id else None

    @property
    def data(self) -> dict[str, Any]:
        return dict(self.raw.get("data") or {})

    @property
    def custom_id(self) -> Optional[str]:
        custom_id = self.data.get("custom_id")
        return str(custom_id) if custom_id else None

    @property
    def component_type(self) -> Optional[int]:
        value = self.data.get("component_type")
        return int(value) if value is not None else None

    @property
    def values(self) -> list[str]:
        """The chosen values of a select-menu interaction."""
        return [str(v) for v in (self.data.get("values") or [])]

    @property
    def user(self) -> Optional[User]:
        raw_user = self.raw.get("user")
        if not isinstance(raw_user, dict):
            member = self.raw.get("member")
            if isinstance(member, dict) and isinstance(member.get("user"), dict):
                raw_user = member["user"]
        if isinstance(raw_user, dict):
            return User(self._client, raw_user)
        return None

    @property
    def member(self) -> Optional[GuildMember]:
        member = self.raw.get("member")
        if isinstance(member, dict) and self.guild_id:
            return GuildMember(self._client, member, self.guild_id)
        return None

    @property
    def message(self) -> Optional[Message]:
        """The message the component lives on (component and modal-submit
        interactions that originated from a component)."""
        raw_message = self.raw.get("message")
        if isinstance(raw_message, dict):
            return Message(self._client, raw_message)
        return None

    @property
    def is_component(self) -> bool:
        return self.type == int(InteractionType.MESSAGE_COMPONENT)

    @property
    def is_modal_submit(self) -> bool:
        return self.type == int(InteractionType.MODAL_SUBMIT)

    @property
    def responded(self) -> bool:
        return self._responded

    def modal_value(self, custom_id: str) -> Optional[str]:
        """One field's submitted value from a modal submit, by custom_id."""
        return self.modal_values().get(custom_id)

    def modal_values(self) -> dict[str, str]:
        """All submitted values of a modal submit, keyed by custom_id.

        The submit payload carries ``data.components`` as action rows,
        each holding one text input; each input contributes its
        ``value`` (an optional input left empty arrives as ``""``).
        """
        result: dict[str, str] = {}
        for component in _walk_components(self.data.get("components") or []):
            custom_id = component.get("custom_id")
            if not custom_id:
                continue
            if isinstance(component.get("value"), str):
                result[str(custom_id)] = component["value"]
        return result

    # --- the initial answer (one-shot) --------------------------------------

    def _mark_responded(self) -> None:
        if self._responded:
            raise AlreadyRespondedError(
                "This interaction already received its initial answer"
            )
        self._responded = True

    async def reply(
        self,
        content: Optional[str] = None,
        *,
        embeds: Optional[list[Any]] = None,
        components: Optional[list[Any]] = None,
        ephemeral: bool = False,
        tts: bool = False,
        allowed_mentions: Optional[dict[str, Any]] = None,
    ) -> Any:
        """Answer with a new message (callback type 4)."""
        self._mark_responded()
        return await self._client.rest.interactions.respond_message(
            self.id,
            self.token,
            content=content,
            embeds=embeds,
            components=components,
            ephemeral=ephemeral,
            tts=tts,
            allowed_mentions=allowed_mentions,
        )

    async def defer(self) -> Any:
        """Acknowledge now (type 5); fill the answer in with
        :meth:`edit_original` when it is ready. A deferred answer
        carries no payload, so it cannot start out ephemeral."""
        self._mark_responded()
        return await self._client.rest.interactions.defer(self.id, self.token)

    async def defer_update(self) -> Any:
        """Acknowledge (type 6) without touching the message the component
        lives on."""
        self._mark_responded()
        return await self._client.rest.interactions.defer_update(self.id, self.token)

    async def update(
        self,
        *,
        content: Optional[str] = None,
        embeds: Optional[list[Any]] = None,
        components: Optional[list[Any]] = None,
        allowed_mentions: Optional[dict[str, Any]] = None,
    ) -> Any:
        """Edit, in place, the message the component lives on (type 7)."""
        self._mark_responded()
        return await self._client.rest.interactions.update_message(
            self.id,
            self.token,
            content=content,
            embeds=embeds,
            components=components,
            allowed_mentions=allowed_mentions,
        )

    async def show_modal(self, modal: Any) -> Any:
        """Open a modal for the user who interacted (type 9). Not valid
        on a modal submit: a submit cannot be answered with another modal."""
        if self.is_modal_submit:
            raise AlreadyRespondedError(
                "A modal submit cannot be answered with another modal"
            )
        self._mark_responded()
        return await self._client.rest.interactions.show_modal(
            self.id, self.token, modal
        )

    #: Alias matching the vocabulary of the design documents.
    open_modal = show_modal

    # --- follow-ups -----------------------------------------------------------

    async def edit_original(
        self,
        *,
        content: Optional[str] = None,
        embeds: Optional[list[Any]] = None,
        components: Optional[list[Any]] = None,
        allowed_mentions: Optional[dict[str, Any]] = None,
    ) -> Message:
        raw = await self._client.rest.interactions.edit_original(
            self.id,
            self.token,
            content=content,
            embeds=embeds,
            components=components,
            allowed_mentions=allowed_mentions,
        )
        return Message(self._client, raw)

    async def followup(
        self,
        content: Optional[str] = None,
        *,
        embeds: Optional[list[Any]] = None,
        components: Optional[list[Any]] = None,
        ephemeral: bool = False,
        allowed_mentions: Optional[dict[str, Any]] = None,
    ) -> Message:
        """Send an additional message under the interaction token."""
        raw = await self._client.rest.interactions.followup(
            self.id,
            self.token,
            content=content,
            embeds=embeds,
            components=components,
            ephemeral=ephemeral,
            allowed_mentions=allowed_mentions,
        )
        return Message(self._client, raw)


def _walk_components(components: list[Any]) -> list[dict[str, Any]]:
    """Flatten a submitted component tree (action rows wrap the fields)."""
    flat: list[dict[str, Any]] = []
    for component in components:
        if not isinstance(component, dict):
            continue
        flat.append(component)
        children = component.get("components")
        if isinstance(children, list):
            flat.extend(_walk_components(children))
    return flat
