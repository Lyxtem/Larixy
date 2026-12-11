# SPDX-License-Identifier: Apache-2.0
"""The base entity: a wrapper over a raw API object.

Entities wrap the raw API objects — the raw payload is always available
as ``.raw`` — and carry the actions you expect.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from ..client import Client


class BaseEntity:
    def __init__(self, client: "Client", raw: dict[str, Any]) -> None:
        self._client = client
        self.raw = raw

    @property
    def client(self) -> "Client":
        return self._client

    @property
    def id(self) -> str:
        return str(self.raw.get("id", ""))

    def __repr__(self) -> str:
        return f"<{type(self).__name__} id={self.id}>"

    def __eq__(self, other: object) -> bool:
        return type(self) is type(other) and isinstance(other, BaseEntity) and self.id == other.id

    def __hash__(self) -> int:
        return hash((type(self).__name__, self.id))
