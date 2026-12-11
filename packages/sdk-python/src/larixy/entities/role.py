# SPDX-License-Identifier: Apache-2.0
"""The Role entity. Mirrors ``entities/role.ts``."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from ..builders.permissions import PermissionsBitField
from ..types import Snowflake
from .base import BaseEntity

if TYPE_CHECKING:
    from ..client import Client


class Role(BaseEntity):
    def __init__(self, client: "Client", raw: dict[str, Any], guild_id: Snowflake) -> None:
        super().__init__(client, raw)
        self.guild_id = guild_id

    @property
    def name(self) -> str:
        return str(self.raw.get("name", ""))

    @property
    def permissions(self) -> PermissionsBitField:
        return PermissionsBitField(self.raw.get("permissions", "0"))

    @property
    def color(self) -> int:
        return int(self.raw.get("color", 0))

    @property
    def position(self) -> int:
        return int(self.raw.get("position", 0))

    @property
    def mentionable(self) -> bool:
        return bool(self.raw.get("mentionable", False))

    @property
    def mention(self) -> str:
        return f"<@&{self.id}>"

    def __str__(self) -> str:
        return self.mention
