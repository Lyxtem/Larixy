# SPDX-License-Identifier: Apache-2.0
"""Interaction callback and entity tests, fully offline via MockTransport."""

import json
import unittest

import httpx

from larixy import (
    ActionRow,
    AlreadyRespondedError,
    Button,
    Client,
    EmbedBuilder,
    ModalBuilder,
    TextInput,
)
from larixy.entities.interaction import Interaction
from larixy.rest import RESTClient

BASE = "https://api.example.test/v1"
INTERACTION_ID = "123456789012345678"
INTERACTION_TOKEN = "interaction-token"


class Capture:
    def __init__(self, response_body=None, status_code=200):
        self.requests = []
        self.response_body = response_body
        self.status_code = status_code

    def handler(self, request: httpx.Request) -> httpx.Response:
        body = request.content.decode("utf-8") if request.content else ""
        self.requests.append(
            {
                "method": request.method,
                "path": request.url.path,
                "authorization": request.headers.get("authorization"),
                "json": json.loads(body) if body else None,
            }
        )
        if self.response_body is None:
            return httpx.Response(self.status_code)
        return httpx.Response(self.status_code, json=self.response_body)


def make_rest(capture: Capture) -> RESTClient:
    return RESTClient(
        token="bot-token",
        base_url=BASE,
        http_transport=httpx.MockTransport(capture.handler),
    )


def make_client(capture: Capture) -> Client:
    return Client(
        token="bot-token",
        base_url=BASE,
        gateway_url="wss://gateway.example.test",
        http_transport=httpx.MockTransport(capture.handler),
    )


class InteractionResourceTests(unittest.IsolatedAsyncioTestCase):
    async def asyncTearDown(self) -> None:
        rest = getattr(self, "rest", None)
        if rest is not None:
            await rest.close()

    async def test_ephemeral_reply_uses_callback_type_4_and_flag_64(self) -> None:
        capture = Capture()
        self.rest = make_rest(capture)

        await self.rest.interactions.respond_message(
            INTERACTION_ID,
            INTERACTION_TOKEN,
            content="Only you can see this",
            embeds=[EmbedBuilder().set_title("Details")],
            components=[ActionRow(Button("demo:again", label="Again"))],
            ephemeral=True,
        )

        self.assertEqual(len(capture.requests), 1)
        request = capture.requests[0]
        self.assertEqual(request["method"], "POST")
        self.assertEqual(
            request["path"],
            f"/v1/interactions/{INTERACTION_ID}/{INTERACTION_TOKEN}/callback",
        )
        self.assertIsNone(request["authorization"])
        self.assertEqual(request["json"]["type"], 4)
        self.assertEqual(request["json"]["data"]["content"], "Only you can see this")
        self.assertEqual(request["json"]["data"]["flags"], 64)
        self.assertEqual(request["json"]["data"]["embeds"][0]["title"], "Details")
        self.assertEqual(
            request["json"]["data"]["components"][0]["components"][0]["custom_id"],
            "demo:again",
        )

    async def test_defer_defer_update_and_update_callback_types(self) -> None:
        capture = Capture()
        self.rest = make_rest(capture)

        await self.rest.interactions.defer(INTERACTION_ID, INTERACTION_TOKEN)
        await self.rest.interactions.defer_update(INTERACTION_ID, INTERACTION_TOKEN)
        await self.rest.interactions.update_message(
            INTERACTION_ID, INTERACTION_TOKEN, content="Updated"
        )

        self.assertEqual([r["json"]["type"] for r in capture.requests], [5, 6, 7])
        # A deferred answer (type 5 or 6) carries no payload at all.
        self.assertNotIn("data", capture.requests[0]["json"])
        self.assertNotIn("data", capture.requests[1]["json"])
        self.assertEqual(capture.requests[2]["json"]["data"]["content"], "Updated")
        self.assertTrue(
            all(r["authorization"] is None for r in capture.requests)
        )

    async def test_show_modal_uses_callback_type_9(self) -> None:
        capture = Capture()
        self.rest = make_rest(capture)
        modal = ModalBuilder("survey:submit", "Survey").add_text_input(
            TextInput("survey:name", "Name")
        )

        await self.rest.interactions.show_modal(
            INTERACTION_ID, INTERACTION_TOKEN, modal
        )

        request = capture.requests[0]
        self.assertEqual(request["json"]["type"], 9)
        self.assertEqual(request["json"]["data"]["custom_id"], "survey:submit")
        self.assertEqual(
            request["json"]["data"]["components"][0]["components"][0]["custom_id"],
            "survey:name",
        )

    async def test_original_and_followup_routes(self) -> None:
        capture = Capture(
            response_body={
                "id": "987654321",
                "channel_id": "555",
                "content": "Original",
            }
        )
        self.rest = make_rest(capture)

        edited = await self.rest.interactions.edit_original(
            INTERACTION_ID, INTERACTION_TOKEN, content="Edited"
        )
        followup = await self.rest.interactions.followup(
            INTERACTION_ID, INTERACTION_TOKEN, content="Extra", ephemeral=True
        )

        self.assertEqual(edited["content"], "Original")
        self.assertEqual(followup["content"], "Original")
        self.assertEqual(
            [(r["method"], r["path"]) for r in capture.requests],
            [
                (
                    "PATCH",
                    f"/v1/interactions/{INTERACTION_ID}/{INTERACTION_TOKEN}/messages/@original",
                ),
                (
                    "POST",
                    f"/v1/interactions/{INTERACTION_ID}/{INTERACTION_TOKEN}/followups",
                ),
            ],
        )
        self.assertEqual(capture.requests[0]["json"]["content"], "Edited")
        self.assertEqual(capture.requests[1]["json"]["flags"], 64)
        self.assertTrue(
            all(r["authorization"] is None for r in capture.requests)
        )


class InteractionEntityTests(unittest.IsolatedAsyncioTestCase):
    async def asyncTearDown(self) -> None:
        client = getattr(self, "client", None)
        if client is not None:
            await client.close()

    def test_modal_submit_values_are_flattened(self) -> None:
        interaction = Interaction(
            object(),
            {
                "id": INTERACTION_ID,
                "token": INTERACTION_TOKEN,
                "type": 5,
                "data": {
                    "custom_id": "survey:submit",
                    "components": [
                        {
                            "type": 1,
                            "components": [
                                {
                                    "type": 4,
                                    "custom_id": "survey:name",
                                    "value": "Lyxtem",
                                }
                            ],
                        },
                        {
                            "type": 1,
                            "components": [
                                {
                                    "type": 4,
                                    "custom_id": "survey:feedback",
                                    "value": "",
                                }
                            ],
                        },
                    ],
                },
            },
        )

        self.assertTrue(interaction.is_modal_submit)
        self.assertEqual(interaction.custom_id, "survey:submit")
        self.assertEqual(interaction.modal_value("survey:name"), "Lyxtem")
        # An optional input left empty still arrives, with an empty value.
        self.assertEqual(interaction.modal_value("survey:feedback"), "")
        self.assertEqual(
            interaction.modal_values(),
            {"survey:name": "Lyxtem", "survey:feedback": ""},
        )

    async def test_entity_reply_is_one_shot(self) -> None:
        capture = Capture()
        self.client = make_client(capture)
        interaction = Interaction(
            self.client,
            {
                "id": INTERACTION_ID,
                "token": INTERACTION_TOKEN,
                "type": 3,
                "data": {"custom_id": "demo:open", "component_type": 2},
                "user": {"id": "42", "username": "tester"},
            },
        )

        await interaction.reply("Done", ephemeral=True)

        self.assertTrue(interaction.responded)
        self.assertEqual(capture.requests[0]["json"]["type"], 4)
        self.assertEqual(capture.requests[0]["json"]["data"]["flags"], 64)
        with self.assertRaises(AlreadyRespondedError):
            await interaction.defer()
        self.assertEqual(len(capture.requests), 1)

    async def test_modal_submit_cannot_open_another_modal(self) -> None:
        capture = Capture()
        self.client = make_client(capture)
        interaction = Interaction(
            self.client,
            {
                "id": INTERACTION_ID,
                "token": INTERACTION_TOKEN,
                "type": 5,
                "data": {"custom_id": "survey:submit", "components": []},
            },
        )
        modal = ModalBuilder("again", "Again").add_text_input(
            TextInput("field", "Field")
        )

        with self.assertRaises(AlreadyRespondedError):
            await interaction.show_modal(modal)
        self.assertEqual(capture.requests, [])


if __name__ == "__main__":
    unittest.main()
