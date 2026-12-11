# SPDX-License-Identifier: Apache-2.0
"""Builder serialization tests (offline, pure functions)."""

import unittest
from datetime import datetime, timezone

from larixy import (
    ActionRow,
    Button,
    Container,
    EmbedBuilder,
    ModalBuilder,
    SelectOption,
    Separator,
    StringSelect,
    TextDisplay,
    TextInput,
)


class EmbedBuilderTests(unittest.TestCase):
    def test_full_embed_serializes(self) -> None:
        embed = (
            EmbedBuilder()
            .set_title("Release notes")
            .set_description("What shipped")
            .set_url("https://larixy.xyz")
            .set_color(0x5865F2)
            .add_field("Added", "Components", inline=True)
            .add_field("Fixed", "Modals")
            .set_footer("Larixy")
            .set_timestamp(datetime(2026, 12, 9, tzinfo=timezone.utc))
        )
        data = embed.to_dict()
        self.assertEqual(data["title"], "Release notes")
        self.assertEqual(data["color"], 0x5865F2)
        self.assertEqual(
            data["fields"][0],
            {"name": "Added", "value": "Components", "inline": True},
        )
        self.assertEqual(data["fields"][1]["inline"], False)
        self.assertEqual(data["footer"], {"text": "Larixy"})
        self.assertTrue(data["timestamp"].startswith("2026-12-09T00:00:00"))

    def test_empty_embed_serializes_to_empty_dict(self) -> None:
        self.assertEqual(EmbedBuilder().to_dict(), {})


class ComponentBuilderTests(unittest.TestCase):
    def test_button_row_serializes(self) -> None:
        row = ActionRow(
            Button("survey:open", label="Take the survey", style=1),
            Button.link("https://larixy.xyz", "Website"),
        )
        data = row.to_dict()
        self.assertEqual(data["type"], 1)
        self.assertEqual(
            data["components"][0],
            {"type": 2, "style": 1, "custom_id": "survey:open", "label": "Take the survey"},
        )
        self.assertEqual(data["components"][1]["style"], 5)
        self.assertEqual(data["components"][1]["url"], "https://larixy.xyz")
        self.assertNotIn("custom_id", data["components"][1])

    def test_button_validation(self) -> None:
        with self.assertRaises(ValueError):
            Button("x" * 101, label="too long id")
        with self.assertRaises(ValueError):
            Button("ok:id", label="y" * 81)
        with self.assertRaises(ValueError):
            Button("ok:id", style=6)  # button styles only go 1-5
        with self.assertRaises(ValueError):
            Button(label="no id and no url")

    def test_string_select_serializes(self) -> None:
        select = StringSelect(
            "pick:one",
            [SelectOption("Alpha", "a"), SelectOption("Beta", "b", description="second")],
            placeholder="Pick one",
            min_values=1,
            max_values=1,
        )
        data = select.to_dict()
        self.assertEqual(data["type"], 3)
        self.assertEqual(data["options"][0], {"label": "Alpha", "value": "a"})
        self.assertEqual(data["options"][1]["description"], "second")
        self.assertEqual(data["placeholder"], "Pick one")

    def test_string_select_option_bounds(self) -> None:
        with self.assertRaises(ValueError):
            StringSelect("s", [])
        with self.assertRaises(ValueError):
            StringSelect("s", [SelectOption(f"L{i}", f"v{i}") for i in range(26)])

    def test_v2_components_serialize(self) -> None:
        container = Container(
            TextDisplay("# Title"),
            Separator(spacing=2),
            ActionRow(Button("demo:ok", label="OK")),
            accent_color=0x57F287,
        )
        data = container.to_dict()
        self.assertEqual(data["type"], 17)
        self.assertEqual(data["accent_color"], 0x57F287)
        self.assertEqual(data["components"][0], {"type": 10, "content": "# Title"})
        self.assertEqual(data["components"][1], {"type": 14, "spacing": 2, "divider": True})
        row = data["components"][2]
        self.assertEqual(row["type"], 1)
        self.assertEqual(row["components"][0]["custom_id"], "demo:ok")

    def test_action_row_rules(self) -> None:
        # A select menu must be alone in its row.
        with self.assertRaises(ValueError):
            ActionRow(
                StringSelect("s", [SelectOption("Alpha", "a")]),
                Button("b", label="B"),
            ).to_dict()
        # At most 5 buttons per row.
        with self.assertRaises(ValueError):
            ActionRow(*[Button(f"b{i}", label="B") for i in range(6)]).to_dict()


class ModalBuilderTests(unittest.TestCase):
    def test_modal_wraps_inputs_in_action_rows(self) -> None:
        modal = (
            ModalBuilder("survey:submit", "Quick survey")
            .add_text_input(TextInput("survey:name", "Your name", max_length=50))
            .add_text_input(
                TextInput(
                    "survey:feedback",
                    "Anything else?",
                    style=TextInput.PARAGRAPH,
                    required=False,
                )
            )
        )
        data = modal.to_dict()
        self.assertEqual(data["custom_id"], "survey:submit")
        self.assertEqual(data["title"], "Quick survey")
        self.assertEqual(len(data["components"]), 2)
        first = data["components"][0]
        self.assertEqual(first["type"], 1)  # action row
        field = first["components"][0]
        self.assertEqual(field["type"], 4)  # text input
        self.assertEqual(field["custom_id"], "survey:name")
        self.assertEqual(field["style"], 1)  # short
        self.assertEqual(field["required"], True)
        self.assertEqual(field["max_length"], 50)
        second = data["components"][1]["components"][0]
        self.assertEqual(second["style"], 2)  # paragraph
        self.assertEqual(second["required"], False)

    def test_modal_validation(self) -> None:
        with self.assertRaises(ValueError):
            ModalBuilder("m:1", "t" * 46)
        with self.assertRaises(ValueError):
            TextInput("f", "L", max_length=0)
        with self.assertRaises(ValueError):
            TextInput("f", "L", placeholder="p" * 101)
        modal = ModalBuilder("m:1", "Form")
        for i in range(5):
            modal.add_text_input(TextInput(f"f{i}", "L"))
        with self.assertRaises(ValueError):
            modal.add_text_input(TextInput("f6", "L"))


if __name__ == "__main__":
    unittest.main()
