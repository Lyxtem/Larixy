# SPDX-License-Identifier: Apache-2.0
"""Rich Presence V1: builder limits, PRESENCE_ERROR, rate-limit retry."""

import asyncio
import json
import unittest
from datetime import datetime, timezone

from larixy.builders import ActivityBuilder, activity_to_dict
from larixy.gateway.client import GatewayClient
from larixy.types import GATEWAY_EVENTS, ActivityType, PresenceErrorCode


class FakeWebSocket:
    def __init__(self) -> None:
        self.sent: list[dict] = []

    async def send(self, frame: str) -> None:
        self.sent.append(json.loads(frame))


class ActivityBuilderTests(unittest.TestCase):
    def test_builds_playing_activity(self) -> None:
        start = int(datetime(2026, 12, 14, tzinfo=timezone.utc).timestamp() * 1000)
        activity = (
            ActivityBuilder.playing("Valorant")
            .set_details("En partida competitiva")
            .set_state("En grupo de 3")
            .set_start_timestamp(start)
            .set_end_timestamp(None)
            .to_dict()
        )
        self.assertEqual(
            activity,
            {
                "type": 0,
                "name": "Valorant",
                "details": "En partida competitiva",
                "state": "En grupo de 3",
                "timestamps": {"start": start, "end": None},
            },
        )

    def test_other_v1_types(self) -> None:
        self.assertEqual(ActivityBuilder.listening("Spotify").to_dict()["type"], 2)
        self.assertEqual(ActivityBuilder.watching("Una película").to_dict()["type"], 3)
        self.assertEqual(ActivityBuilder.competing("Torneo").to_dict()["type"], 5)
        self.assertEqual(int(ActivityType.PLAYING), 0)

    def test_limits_enforced_locally(self) -> None:
        with self.assertRaises(ValueError):
            ActivityBuilder.playing("").to_dict()
        with self.assertRaises(ValueError):
            ActivityBuilder.playing("x" * 65).to_dict()
        with self.assertRaises(ValueError):
            ActivityBuilder.playing("Ok").set_details("x" * 129)
        with self.assertRaises(ValueError):
            ActivityBuilder.playing("Ok").set_state("con\nsalto")
        with self.assertRaises(ValueError):
            ActivityBuilder.playing("Ok").set_start_timestamp(2000).set_end_timestamp(1000).to_dict()

    def test_plain_dict_passthrough_and_event_catalog(self) -> None:
        plain = {"type": 0, "name": "Valorant"}
        self.assertIs(activity_to_dict(plain), plain)
        self.assertIn("PRESENCE_ERROR", GATEWAY_EVENTS)
        self.assertEqual(PresenceErrorCode.RATE_LIMITED, "rate_limited")


class PresenceGatewayTests(unittest.IsolatedAsyncioTestCase):
    async def _ready_client(self) -> tuple[GatewayClient, FakeWebSocket]:
        client = GatewayClient(token="test-token", url="wss://gateway.test")
        ws = FakeWebSocket()
        client._ws = ws
        return client, ws

    async def test_presence_error_without_handler_is_ignored(self) -> None:
        client, ws = await self._ready_client()
        await client._handle_payload(
            ws,
            {
                "op": 0,
                "t": "PRESENCE_ERROR",
                "s": 2,
                "d": {"code": "invalid_activity", "message": "bad", "applied": True},
            },
        )
        seen: list[dict] = []
        client.add_listener("PRESENCE_ERROR", seen.append)
        await client._handle_payload(
            ws,
            {
                "op": 0,
                "t": "PRESENCE_ERROR",
                "s": 3,
                "d": {"code": "not_allowed", "message": "bots only", "applied": True},
            },
        )
        self.assertEqual(seen[0]["code"], "not_allowed")

    async def test_rate_limited_waits_and_sends_only_latest(self) -> None:
        client, ws = await self._ready_client()
        client.update_presence(
            {"status": "online", "activities": [ActivityBuilder.playing("First")]}
        )
        await asyncio.sleep(0.01)
        self.assertEqual(len(ws.sent), 1)
        self.assertEqual(ws.sent[0]["d"]["activities"], [{"type": 0, "name": "First"}])

        await client._handle_payload(
            ws,
            {
                "op": 0,
                "t": "PRESENCE_ERROR",
                "s": 2,
                "d": {
                    "code": "rate_limited",
                    "message": "slow down",
                    "applied": False,
                    "retry_after": 0.05,
                },
            },
        )
        client.update_presence({"status": "online", "activities": [{"type": 0, "name": "Intermediate"}]})
        client.update_presence({"status": "idle", "activities": [{"type": 2, "name": "Latest"}]})
        await asyncio.sleep(0.01)
        self.assertEqual(len(ws.sent), 1, "intermediate requests dropped in the SDK")
        await asyncio.sleep(0.09)
        self.assertEqual(len(ws.sent), 2)
        self.assertEqual(
            ws.sent[1]["d"], {"status": "idle", "activities": [{"type": 2, "name": "Latest"}]}
        )
        client.disconnect()


if __name__ == "__main__":
    unittest.main()
