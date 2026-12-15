# SPDX-License-Identifier: Apache-2.0
"""Rich Presence activity builder (V1: text only, bots only, max one).

Mirrors ``builders/activity.ts`` in the TypeScript SDK, with Python
snake_case method names. Plain dicts work everywhere a builder does;
the builder mirrors the gateway V1 limits (name 1-64, details/state
up to 128, no control characters or newlines, end after start) so
mistakes fail locally instead of coming back as PRESENCE_ERROR
``invalid_activity``.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Optional, Union

from ..types import ActivityType

_CONTROL = re.compile(r"[\x00-\x1f\x7f]")


def _check_text(field: str, value: str, max_len: int, allow_empty: bool = False) -> str:
    trimmed = value.strip()
    if (not allow_empty and len(trimmed) == 0) or len(trimmed) > max_len:
        raise ValueError(
            f"Activity {field} must be {'at most' if allow_empty else '1 to'} {max_len} characters"
        )
    if _CONTROL.search(trimmed):
        raise ValueError(f"Activity {field} must not contain control characters or newlines")
    return trimmed


def _to_ms(when: Union[datetime, int]) -> int:
    if isinstance(when, datetime):
        return int(when.timestamp() * 1000)
    if isinstance(when, bool) or not isinstance(when, int):
        raise ValueError("Activity timestamps must be integer Unix milliseconds")
    return when


class ActivityBuilder:
    """Fluent builder for one Rich Presence activity."""

    def __init__(self, type: ActivityType = ActivityType.PLAYING, name: str = "") -> None:
        self._data: dict[str, Any] = {"type": int(type), "name": name}

    @classmethod
    def playing(cls, name: str) -> "ActivityBuilder":
        return cls(ActivityType.PLAYING, name)

    @classmethod
    def listening(cls, name: str) -> "ActivityBuilder":
        return cls(ActivityType.LISTENING, name)

    @classmethod
    def watching(cls, name: str) -> "ActivityBuilder":
        return cls(ActivityType.WATCHING, name)

    @classmethod
    def competing(cls, name: str) -> "ActivityBuilder":
        return cls(ActivityType.COMPETING, name)

    def set_type(self, type: ActivityType) -> "ActivityBuilder":
        self._data["type"] = int(type)
        return self

    def set_name(self, name: str) -> "ActivityBuilder":
        self._data["name"] = _check_text("name", name, 64)
        return self

    def set_details(self, details: Optional[str]) -> "ActivityBuilder":
        if details is None:
            self._data.pop("details", None)
        else:
            self._data["details"] = _check_text("details", details, 128, allow_empty=True)
        return self

    def set_state(self, state: Optional[str]) -> "ActivityBuilder":
        if state is None:
            self._data.pop("state", None)
        else:
            self._data["state"] = _check_text("state", state, 128, allow_empty=True)
        return self

    def set_start_timestamp(self, when: Union[datetime, int, None]) -> "ActivityBuilder":
        """Start of the activity (elapsed counter). datetime or Unix ms."""
        timestamps = dict(self._data.get("timestamps") or {})
        timestamps["start"] = None if when is None else _to_ms(when)
        self._data["timestamps"] = timestamps
        return self

    def set_end_timestamp(self, when: Union[datetime, int, None]) -> "ActivityBuilder":
        """End of the activity (remaining counter); None means no end."""
        timestamps = dict(self._data.get("timestamps") or {})
        timestamps["end"] = None if when is None else _to_ms(when)
        self._data["timestamps"] = timestamps
        return self

    def to_dict(self) -> dict[str, Any]:
        """The gateway payload. A copy: mutating it does not affect the builder."""
        name = _check_text("name", str(self._data.get("name", "")), 64)
        timestamps = self._data.get("timestamps")
        if timestamps:
            start, end = timestamps.get("start"), timestamps.get("end")
            if isinstance(start, int) and isinstance(end, int) and end <= start:
                raise ValueError("Activity timestamps.end must be after timestamps.start")
        result: dict[str, Any] = {"type": int(self._data["type"]), "name": name}
        if "details" in self._data:
            result["details"] = self._data["details"]
        if "state" in self._data:
            result["state"] = self._data["state"]
        if timestamps is not None:
            result["timestamps"] = dict(timestamps)
        return result

    @classmethod
    def from_dict(cls, data: Union[dict[str, Any], "ActivityBuilder"]) -> "ActivityBuilder":
        if isinstance(data, ActivityBuilder):
            return data
        builder = cls(ActivityType(int(data["type"])), str(data.get("name", "")))
        builder._data = dict(data)
        if isinstance(builder._data.get("timestamps"), dict):
            builder._data["timestamps"] = dict(builder._data["timestamps"])
        return builder


def activity_to_dict(activity: Union[dict[str, Any], ActivityBuilder]) -> dict[str, Any]:
    """Normalize an activity given as dict or builder into gateway data."""
    return activity.to_dict() if isinstance(activity, ActivityBuilder) else activity
