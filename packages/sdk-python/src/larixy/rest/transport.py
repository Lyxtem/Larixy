# SPDX-License-Identifier: Apache-2.0
"""The HTTP engine of the REST client, built on httpx.

Mirrors ``rest/transport.ts`` in the TypeScript SDK: instance discovery,
auth, per-bucket queues, 429 absorption with the body's ``retry_after``,
global-limit pauses, and bounded backoff retries on 5xx/network failures
for idempotent methods. Non-idempotent requests, such as sending a
message, are never retried blindly, so a flaky network cannot post twice.
"""

from __future__ import annotations

import asyncio
import platform
import urllib.parse
from typing import Any, Optional

import httpx

from ..errors import LarixyAPIError, LarixyRateLimitError
from ..version import VERSION
from .ratelimit import BucketQueue, bucket_key, jitter

DEFAULT_ORIGIN = "https://larixy.xyz"
IDEMPOTENT_METHODS = frozenset({"GET", "HEAD", "PUT", "DELETE", "OPTIONS"})


class RestTransport:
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
        timeout: float = 30.0,
    ) -> None:
        self._token = token
        self.origin = (origin or DEFAULT_ORIGIN).rstrip("/")
        self._explicit_base_url = base_url.rstrip("/") if base_url else None
        self.user_agent = user_agent or (
            f"larixy-python/{VERSION} (Python {platform.python_version()})"
        )
        self.max_rate_limit_retries = max_rate_limit_retries
        self.max_server_retries = max_server_retries
        self.queue = BucketQueue()
        self._client = httpx.AsyncClient(
            transport=http_transport, timeout=timeout, follow_redirects=False
        )
        self._base_url: Optional[str] = self._explicit_base_url
        self._well_known: Optional[dict[str, Any]] = None
        self._discovery_lock = asyncio.Lock()

    async def close(self) -> None:
        await self._client.aclose()

    # --- discovery -----------------------------------------------------

    async def well_known(self) -> dict[str, Any]:
        """The instance's discovery document (/.well-known/larixy), cached."""
        if self._well_known is not None:
            return self._well_known
        async with self._discovery_lock:
            if self._well_known is None:
                response = await self._client.get(
                    f"{self.origin}/.well-known/larixy",
                    headers={"accept": "application/json", "user-agent": self.user_agent},
                )
                if response.status_code >= 400:
                    raise LarixyAPIError(
                        status=response.status_code,
                        code="DISCOVERY_FAILED",
                        message=f"Instance discovery failed: HTTP {response.status_code}",
                        method="GET",
                        path="/.well-known/larixy",
                    )
                self._well_known = response.json()
        return self._well_known

    async def base_url(self) -> str:
        """The API base URL: explicit, discovered, or the conventional fallback."""
        if self._base_url is not None:
            return self._base_url
        try:
            well_known = await self.well_known()
            api = (well_known.get("endpoints") or {}).get("api")
            if isinstance(api, str) and api:
                self._base_url = api.rstrip("/")
                return self._base_url
        except Exception:
            # Discovery is an optimization; the conventional path works.
            pass
        self._base_url = f"{self.origin}/api/v1"
        return self._base_url

    async def gateway_url(self) -> str:
        """The gateway URL from discovery (used by the gateway client)."""
        well_known = await self.well_known()
        return str((well_known.get("endpoints") or {}).get("gateway", ""))

    # --- requests ------------------------------------------------------

    async def request(
        self,
        method: str,
        path: str,
        *,
        query: Optional[dict[str, Any]] = None,
        json: Any = None,
        form: Optional[dict[str, Any]] = None,
        files: Optional[dict[str, Any]] = None,
        auth: bool = True,
        reason: Optional[str] = None,
    ) -> Any:
        key = bucket_key(method, path)
        return await self.queue.run(
            key, lambda: self._execute(method, path, key, query, json, form, files, auth, reason)
        )

    async def fetch_raw(
        self,
        url: str,
        *,
        method: str = "GET",
        content: Optional[bytes] = None,
        headers: Optional[dict[str, str]] = None,
    ) -> httpx.Response:
        """A raw request against an absolute URL, without auth or queues (uploads)."""
        return await self._client.request(method, url, content=content, headers=headers)

    async def _execute(
        self,
        method: str,
        path: str,
        key: str,
        query: Optional[dict[str, Any]],
        json_body: Any,
        form: Optional[dict[str, Any]],
        files: Optional[dict[str, Any]],
        auth: bool,
        reason: Optional[str],
    ) -> Any:
        base = await self.base_url()
        url = f"{base}{path}"
        params = (
            {k: v for k, v in query.items() if v is not None} if query else None
        )
        headers: dict[str, str] = {
            "accept": "application/json",
            "user-agent": self.user_agent,
        }
        if auth:
            headers["authorization"] = f"Bot {self._token}"
        if reason:
            headers["x-audit-log-reason"] = urllib.parse.quote(reason, safe="")

        rate_limit_attempts = 0
        server_attempts = 0
        while True:
            try:
                response = await self._client.request(
                    method,
                    url,
                    params=params,
                    json=json_body,
                    data=form,
                    files=files,
                    headers=headers,
                )
            except httpx.TransportError:
                if method in IDEMPOTENT_METHODS and server_attempts < self.max_server_retries:
                    server_attempts += 1
                    await asyncio.sleep(jitter(500 * 2**server_attempts) / 1000.0)
                    continue
                raise

            self.queue.update_from_headers(key, response.headers)

            if response.status_code == 429:
                parsed = _safe_json(response)
                retry_after = (
                    float(parsed["retry_after"])
                    if isinstance(parsed, dict) and isinstance(parsed.get("retry_after"), (int, float))
                    else 1.0
                )
                is_global = (
                    isinstance(parsed, dict) and parsed.get("global") is True
                ) or response.headers.get("x-ratelimit-scope") == "global"
                if rate_limit_attempts < self.max_rate_limit_retries:
                    rate_limit_attempts += 1
                    self.queue.pause(key, jitter(retry_after * 1000), is_global)
                    await asyncio.sleep(jitter(retry_after * 1000) / 1000.0)
                    continue
                raise LarixyRateLimitError(
                    body=parsed or {},
                    retry_after=retry_after,
                    is_global=is_global,
                    scope=response.headers.get("x-ratelimit-scope"),
                    bucket=response.headers.get("x-ratelimit-bucket"),
                    method=method,
                    path=path,
                )

            if (
                response.status_code >= 500
                and method in IDEMPOTENT_METHODS
                and server_attempts < self.max_server_retries
            ):
                server_attempts += 1
                retry_after_header = response.headers.get("retry-after")
                wait_ms = 500 * 2**server_attempts
                if retry_after_header:
                    try:
                        seconds = float(retry_after_header)
                        if seconds > 0:
                            wait_ms = seconds * 1000
                    except ValueError:
                        pass
                await asyncio.sleep(jitter(wait_ms) / 1000.0)
                continue

            if response.status_code >= 400:
                raise LarixyAPIError.from_body(
                    response.status_code, _safe_json(response), method, path
                )

            if response.status_code == 204:
                return None
            content_type = response.headers.get("content-type", "")
            if "application/json" in content_type:
                return response.json()
            return response.text


def _safe_json(response: httpx.Response) -> Any:
    try:
        return response.json()
    except Exception:
        return None
