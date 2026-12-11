# SPDX-License-Identifier: Apache-2.0
"""Gateway payload encoding tests (offline, pure functions)."""

import json
import unittest

from larixy.gateway import (
    build_heartbeat,
    build_identify,
    build_resume,
    decode_payload,
    encode_payload,
    with_gateway_query,
)
from larixy.types import GatewayOpcode


class GatewayPayloadTests(unittest.TestCase):
    def test_identify_shape(self) -> None:
        payload = build_identify("secret-token", presence={"status": "online"})
        self.assertEqual(payload["op"], int(GatewayOpcode.IDENTIFY))
        data = payload["d"]
        # The gateway takes the raw token: no "Bot " prefix.
        self.assertEqual(data["token"], "secret-token")
        self.assertIn("properties", data)
        self.assertIn("os", data["properties"])
        # There are no gateway intents in Larixy.
        self.assertNotIn("intents", data)
        self.assertEqual(data["presence"], {"status": "online"})

    def test_identify_omits_unset_optionals(self) -> None:
        data = build_identify("t")["d"]
        self.assertNotIn("presence", data)
        self.assertNotIn("ignored_events", data)
        self.assertNotIn("shard", data)

    def test_identify_with_ignored_events(self) -> None:
        data = build_identify("t", ignored_events=["MESSAGE_CREATE"])["d"]
        self.assertEqual(data["ignored_events"], ["MESSAGE_CREATE"])

    def test_resume_shape(self) -> None:
        payload = build_resume("tok", "session-1", 42)
        self.assertEqual(payload["op"], int(GatewayOpcode.RESUME))
        self.assertEqual(
            payload["d"], {"token": "tok", "session_id": "session-1", "seq": 42}
        )

    def test_heartbeat_shape(self) -> None:
        self.assertEqual(build_heartbeat(None), {"op": 1, "d": None})
        self.assertEqual(build_heartbeat(7), {"op": 1, "d": 7})

    def test_encode_decode_round_trip(self) -> None:
        payload = {"op": 0, "t": "MESSAGE_CREATE", "s": 3, "d": {"content": "hi"}}
        wire = encode_payload(
            payload["op"], payload["d"], s=payload["s"], t=payload["t"]
        )
        self.assertEqual(decode_payload(wire), payload)
        self.assertEqual(
            decode_payload(json.dumps(payload).encode("utf-8")), payload
        )

    def test_with_gateway_query(self) -> None:
        self.assertEqual(
            with_gateway_query("wss://gw.example.test"),
            "wss://gw.example.test?v=1&encoding=json",
        )
        self.assertEqual(
            with_gateway_query("wss://gw.example.test/?v=1&encoding=json"),
            "wss://gw.example.test/?v=1&encoding=json",
        )
        self.assertEqual(
            with_gateway_query("wss://gw.example.test/socket?foo=bar"),
            "wss://gw.example.test/socket?foo=bar&v=1&encoding=json",
        )


if __name__ == "__main__":
    unittest.main()
