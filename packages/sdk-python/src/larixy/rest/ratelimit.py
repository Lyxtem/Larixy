# SPDX-License-Identifier: Apache-2.0
"""Per-bucket request queues with rate-limit prevention.

Mirrors ``rest/rateLimit.ts`` in the TypeScript SDK. One request per bucket
flies at a time. Response headers teach the manager the real bucket id
behind a route (``X-RateLimit-Bucket``) and when a bucket refills
(``X-RateLimit-Remaining`` / ``X-RateLimit-Reset-After``), so later
requests wait *before* firing instead of eating a 429. A global 429 pauses
every queue.
"""

from __future__ import annotations

import asyncio
import random
import re
import time
from typing import Awaitable, Callable, Optional, TypeVar

T = TypeVar("T")


def jitter(base_ms: float) -> float:
    """Small random jitter so throttled clients do not retry in lockstep."""
    return base_ms + random.random() * 250.0


class BucketQueue:
    """Serializes requests per rate-limit bucket and honors pauses."""

    def __init__(self) -> None:
        self._locks: dict[str, asyncio.Lock] = {}
        self._blocked_until: dict[str, float] = {}
        self._aliases: dict[str, str] = {}
        self._global_blocked_until: float = 0.0

    def _resolve(self, key: str) -> str:
        return self._aliases.get(key, key)

    def _lock_for(self, key: str) -> asyncio.Lock:
        lock = self._locks.get(key)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[key] = lock
        return lock

    async def run(self, key: str, fn: Callable[[], Awaitable[T]]) -> T:
        """Wait for this bucket's turn and for any active pause, then run
        ``fn`` exclusively for the bucket. Returns fn's result."""
        resolved = self._resolve(key)
        async with self._lock_for(resolved):
            wait = max(
                self._blocked_until.get(resolved, 0.0), self._global_blocked_until
            ) - time.monotonic()
            if wait > 0:
                await asyncio.sleep(wait)
            return await fn()

    def update_from_headers(self, key: str, headers: object) -> None:
        """Learn bucket identity and refill timing from response headers."""
        get = getattr(headers, "get", None)
        if get is None:
            return
        bucket = get("x-ratelimit-bucket")
        resolved = self._resolve(key)
        if bucket and bucket != resolved:
            self._aliases[key] = bucket
            resolved = bucket
        remaining = get("x-ratelimit-remaining")
        reset_after = get("x-ratelimit-reset-after")
        if remaining is not None and reset_after is not None:
            try:
                if float(remaining) <= 0:
                    seconds = float(reset_after)
                    if seconds > 0:
                        self._blocked_until[resolved] = time.monotonic() + seconds
            except (TypeError, ValueError):
                pass

    def pause(self, key: str, ms: float, is_global: bool = False) -> None:
        """Pause one bucket (or, with ``is_global``, every bucket) for ``ms``."""
        until = time.monotonic() + ms / 1000.0
        if is_global:
            self._global_blocked_until = max(self._global_blocked_until, until)
        else:
            resolved = self._resolve(key)
            self._blocked_until[resolved] = max(
                self._blocked_until.get(resolved, 0.0), until
            )


_MAJOR_PARAM_PARENTS = {"channels", "guilds", "webhooks"}
_SNOWFLAKE_RE = re.compile(r"^\d{15,}$")


def bucket_key(method: str, path: str) -> str:
    """Queue key for a route: the first id after a major resource
    (channels/guilds/webhooks) stays in the key, every other id segment is
    normalized away, mirroring how the API scopes its buckets."""
    segments = [s for s in path.split("/") if s]
    normalized: list[str] = []
    for index, segment in enumerate(segments):
        if _SNOWFLAKE_RE.match(segment):
            parent = segments[index - 1] if index > 0 else None
            normalized.append(segment if parent in _MAJOR_PARAM_PARENTS else ":id")
        else:
            normalized.append(segment)
    return f"{method} /{'/'.join(normalized)}"
