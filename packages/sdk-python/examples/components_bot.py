# SPDX-License-Identifier: Apache-2.0
"""Components V2 example: a button that opens a modal, and the modal
submit answered with an ephemeral reply.

Flow:
1. Send ``!survey`` in any channel the bot can see. The bot posts a
   message with a "Take the survey" button.
2. Clicking the button (custom_id ``survey:open``) opens a modal with a
   short text input (``survey:name``) and an optional paragraph
   (``survey:feedback``).
3. Submitting the modal (custom_id ``survey:submit``) gets an ephemeral
   thank-you that only the submitter can see.

It also shows the other initial answers: the ``!slow`` command posts a
message whose "Refresh" button defers and then edits the original
message (defer + edit_original), and whose "No-op" button uses
defer_update.

    LARIXY_BOT_TOKEN=<bot token> python components_bot.py
"""

import asyncio
import os

from larixy import (
    ActionRow,
    Button,
    Client,
    Interaction,
    Message,
    ModalBuilder,
    TextInput,
)


async def main() -> None:
    client = Client(
        token=os.environ["LARIXY_BOT_TOKEN"],
        origin=os.environ.get("LARIXY_ORIGIN"),
    )

    @client.on("message_create")
    async def on_message(message: Message) -> None:
        if message.author is not None and message.author.bot:
            return
        if message.content == "!survey":
            await message.reply(
                {
                    "content": "Tell us what you think:",
                    "components": [
                        ActionRow(
                            Button("survey:open", label="Take the survey", style=1)
                        )
                    ],
                }
            )
        elif message.content == "!slow":
            await message.reply(
                {
                    "content": "Press Refresh and I will think for a bit.",
                    "components": [
                        ActionRow(
                            Button("demo:refresh", label="Refresh", style=2),
                            Button("demo:noop", label="No-op", style=2),
                        )
                    ],
                }
            )

    @client.on("interaction_create")
    async def on_interaction(interaction: Interaction) -> None:
        if interaction.is_component and interaction.custom_id == "survey:open":
            modal = (
                ModalBuilder("survey:submit", "Quick survey")
                .add_text_input(
                    TextInput(
                        "survey:name",
                        "Your name",
                        style=TextInput.SHORT,
                        max_length=50,
                    )
                )
                .add_text_input(
                    TextInput(
                        "survey:feedback",
                        "Anything else?",
                        style=TextInput.PARAGRAPH,
                        required=False,
                        placeholder="Optional",
                    )
                )
            )
            await interaction.show_modal(modal)
        elif interaction.is_component and interaction.custom_id == "demo:refresh":
            # Acknowledge first, then fill in the answer when it is ready.
            await interaction.defer_update()
            await asyncio.sleep(1)
            await interaction.edit_original(content="Refreshed. Thanks for waiting.")
        elif interaction.is_component and interaction.custom_id == "demo:noop":
            await interaction.defer_update()

    @client.on("modal_submit")
    async def on_modal_submit(interaction: Interaction) -> None:
        if interaction.custom_id != "survey:submit":
            return
        name = interaction.modal_value("survey:name") or "friend"
        feedback = interaction.modal_value("survey:feedback")
        text = f"Thanks, {name}! Your answers were recorded."
        if feedback:
            text += f" You wrote: {feedback}"
        # Ephemeral: only the person who submitted sees this.
        await interaction.reply(text, ephemeral=True)

    try:
        await client.start()
    finally:
        await client.close()


if __name__ == "__main__":
    asyncio.run(main())
