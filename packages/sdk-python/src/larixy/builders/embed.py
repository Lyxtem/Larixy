# SPDX-License-Identifier: Apache-2.0
"""The embed builder. Mirrors ``builders/embed.ts`` in the TypeScript SDK."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional, Union


class EmbedBuilder:
    """A fluent builder for message embeds.

    ``to_dict()`` produces the embed object the API expects; builders are
    accepted anywhere the REST layer takes an embed.
    """

    def __init__(self) -> None:
        self._data: dict[str, Any] = {}

    def set_title(self, title: str) -> "EmbedBuilder":
        self._data["title"] = title
        return self

    def set_description(self, description: str) -> "EmbedBuilder":
        self._data["description"] = description
        return self

    def set_url(self, url: str) -> "EmbedBuilder":
        self._data["url"] = url
        return self

    def set_color(self, color: Union[int, str]) -> "EmbedBuilder":
        """Color as an integer, or a ``#RRGGBB`` / ``RRGGBB`` hex string."""
        if isinstance(color, str):
            hex_value = color.lstrip("#")
            if len(hex_value) != 6 or any(c not in "0123456789abcdefABCDEF" for c in hex_value):
                raise ValueError(f"Invalid embed color: {color}")
            self._data["color"] = int(hex_value, 16)
        else:
            self._data["color"] = int(color)
        return self

    def set_timestamp(self, when: Optional[Union[datetime, float, str]] = None) -> "EmbedBuilder":
        if when is None:
            when = datetime.now(timezone.utc)
        if isinstance(when, datetime):
            self._data["timestamp"] = when.isoformat().replace("+00:00", "Z")
        elif isinstance(when, (int, float)):
            self._data["timestamp"] = datetime.fromtimestamp(when, tz=timezone.utc).isoformat().replace("+00:00", "Z")
        else:
            self._data["timestamp"] = when
        return self

    def set_author(
        self, name: str, *, url: Optional[str] = None, icon_url: Optional[str] = None
    ) -> "EmbedBuilder":
        author: dict[str, Any] = {"name": name}
        if url is not None:
            author["url"] = url
        if icon_url is not None:
            author["icon_url"] = icon_url
        self._data["author"] = author
        return self

    def set_footer(
        self, text: str, *, icon_url: Optional[str] = None
    ) -> "EmbedBuilder":
        footer: dict[str, Any] = {"text": text}
        if icon_url is not None:
            footer["icon_url"] = icon_url
        self._data["footer"] = footer
        return self

    def set_image(self, url: str) -> "EmbedBuilder":
        self._data["image"] = {"url": url}
        return self

    def set_thumbnail(self, url: str) -> "EmbedBuilder":
        self._data["thumbnail"] = {"url": url}
        return self

    def add_field(self, name: str, value: str, *, inline: bool = False) -> "EmbedBuilder":
        fields = self._data.setdefault("fields", [])
        fields.append({"name": name, "value": value, "inline": inline})
        return self

    def set_fields(self, fields: list[dict[str, Any]]) -> "EmbedBuilder":
        self._data["fields"] = [
            {"name": f["name"], "value": f["value"], "inline": bool(f.get("inline", False))}
            for f in fields
        ]
        return self

    def to_dict(self) -> dict[str, Any]:
        return dict(self._data)


def embed_to_json(embed: Union[EmbedBuilder, dict[str, Any]]) -> dict[str, Any]:
    """Accept an EmbedBuilder or a plain dict and return the wire object."""
    if isinstance(embed, EmbedBuilder):
        return embed.to_dict()
    return embed
