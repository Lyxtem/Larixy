# SPDX-License-Identifier: Apache-2.0
"""REST transport tests, fully offline via httpx.MockTransport."""

import json
import unittest

import httpx

from larixy.errors import LarixyAPIError, LarixyRateLimitError
from larixy.rest.transport import RestTransport

BASE = "https://api.example.test/v1"


def make_transport(handler) -> RestTransport:
    return RestTransport(
        token="test-token",
        base_url=BASE,
        http_transport=httpx.MockTransport(handler),
    )


class TransportTests(unittest.IsolatedAsyncioTestCase):
    async def test_auth_header_and_json(self) -> None:
        seen = {}

        def handler(request: httpx.Request) -> httpx.Response:
            seen["authorization"] = request.headers.get("authorization")
            seen["url"] = str(request.url)
            return httpx.Response(200, json={"id": "123", "username": "bot"})

        transport = make_transport(handler)
        result = await transport.request("GET", "/users/@me")
        self.assertEqual(result["username"], "bot")
        self.assertEqual(seen["authorization"], "Bot test-token")
        self.assertEqual(seen["url"], f"{BASE}/users/@me")
        await transport.close()

    async def test_no_auth_when_disabled(self) -> None:
        seen = {}

        def handler(request: httpx.Request) -> httpx.Response:
            seen["authorization"] = request.headers.get("authorization")
            return httpx.Response(200, json={"ok": True})

        transport = make_transport(handler)
        await transport.request("POST", "/interactions/1/tok/callback", json={}, auth=False)
        self.assertIsNone(seen["authorization"])
        await transport.close()

    async def test_204_returns_none(self) -> None:
        transport = make_transport(lambda request: httpx.Response(204))
        self.assertIsNone(await transport.request("DELETE", "/channels/1"))
        await transport.close()

    async def test_api_error_mapping_with_field_errors(self) -> None:
        body = {
            "code": "VALIDATION_ERROR",
            "message": "Invalid form body",
            "errors": [{"path": "content", "message": "Required", "code": "REQUIRED"}],
        }
        transport = make_transport(lambda request: httpx.Response(400, json=body))
        with self.assertRaises(LarixyAPIError) as ctx:
            await transport.request("POST", "/channels/1/messages", json={})
        error = ctx.exception
        self.assertEqual(error.status, 400)
        self.assertEqual(error.code, "VALIDATION_ERROR")
        self.assertEqual(error.field_errors[0].path, "content")
        self.assertFalse(error.is_slowmode)
        await transport.close()

    async def test_slowmode_is_a_400_with_retry_after(self) -> None:
        body = {"code": "SLOWMODE_RATE_LIMITED", "message": "Slow down", "retry_after": 2.5}
        transport = make_transport(lambda request: httpx.Response(400, json=body))
        with self.assertRaises(LarixyAPIError) as ctx:
            await transport.request("POST", "/channels/1/messages", json={})
        self.assertTrue(ctx.exception.is_slowmode)
        self.assertEqual(ctx.exception.slowmode_retry_after, 2.5)
        await transport.close()

    async def test_429_absorbed_then_success(self) -> None:
        calls = {"count": 0}

        def handler(request: httpx.Request) -> httpx.Response:
            calls["count"] += 1
            if calls["count"] == 1:
                return httpx.Response(
                    429, json={"retry_after": 0, "global": False, "message": "wait"}
                )
            return httpx.Response(200, json={"ok": True})

        transport = make_transport(handler)
        result = await transport.request("GET", "/users/@me")
        self.assertEqual(result, {"ok": True})
        self.assertEqual(calls["count"], 2)
        await transport.close()

    async def test_429_exhaustion_raises_rate_limit_error(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(
                429,
                json={"retry_after": 0, "global": True, "message": "global limit"},
                headers={"x-ratelimit-scope": "global", "x-ratelimit-bucket": "b1"},
            )

        transport = make_transport(handler)
        with self.assertRaises(LarixyRateLimitError) as ctx:
            await transport.request("GET", "/users/@me")
        error = ctx.exception
        self.assertEqual(error.status, 429)
        self.assertEqual(error.retry_after, 0.0)
        self.assertTrue(error.is_global)
        self.assertEqual(error.scope, "global")
        self.assertEqual(error.bucket, "b1")
        await transport.close()

    async def test_discovery_resolves_base_url(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/.well-known/larixy":
                return httpx.Response(
                    200,
                    json={
                        "endpoints": {
                            "api": "https://api.example.test/v9",
                            "gateway": "wss://gw.example.test",
                        }
                    },
                )
            return httpx.Response(200, json={"seen_path": request.url.path})

        transport = RestTransport(
            token="t",
            origin="https://instance.example.test",
            http_transport=httpx.MockTransport(handler),
        )
        self.assertEqual(await transport.base_url(), "https://api.example.test/v9")
        result = await transport.request("GET", "/users/@me")
        self.assertEqual(result["seen_path"], "/v9/users/@me")
        await transport.close()

    async def test_audit_log_reason_header_is_encoded(self) -> None:
        seen = {}

        def handler(request: httpx.Request) -> httpx.Response:
            seen["reason"] = request.headers.get("x-audit-log-reason")
            return httpx.Response(200, json={})

        transport = make_transport(handler)
        await transport.request("DELETE", "/channels/1", reason="spam cleanup #2")
        self.assertEqual(seen["reason"], "spam%20cleanup%20%232")
        await transport.close()


if __name__ == "__main__":
    unittest.main()
