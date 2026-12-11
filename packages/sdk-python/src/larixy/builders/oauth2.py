# SPDX-License-Identifier: Apache-2.0
"""The OAuth2 bot invite URL. Mirrors ``builders/oauth2.ts``."""

from __future__ import annotations

from typing import Optional, Sequence
from urllib.parse import urlencode

from ..types import Snowflake
from .permissions import PermissionResolvable, PermissionsBitField

DEFAULT_ORIGIN = "https://larixy.xyz"


def invite_url(
    client_id: Snowflake,
    *,
    permissions: Optional[PermissionResolvable] = None,
    guild_id: Optional[Snowflake] = None,
    disable_guild_select: bool = False,
    scopes: Sequence[str] = ("bot",),
    origin: str = DEFAULT_ORIGIN,
) -> str:
    """Build the bot invite URL: the instance's OAuth2 authorize page with
    the bot scope. Share it and server admins can add the bot with the
    permissions you request."""
    origin = origin.rstrip("/")
    params: dict[str, str] = {
        "client_id": str(client_id),
        "scope": " ".join(scopes),
    }
    if permissions is not None:
        params["permissions"] = PermissionsBitField(permissions).serialize()
    if guild_id:
        params["guild_id"] = str(guild_id)
    if disable_guild_select:
        params["disable_guild_select"] = "true"
    return f"{origin}/oauth2/authorize?{urlencode(params)}"
