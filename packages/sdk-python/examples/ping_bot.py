# SPDX-License-Identifier: Apache-2.0
"""The guide bot from https://docs.larixy.xyz/bots/your-first-bot/ :
answer ``!ping`` with "Pong!".

Setup:
    pip install -e ..
    LARIXY_BOT_TOKEN=<bot token> python ping_bot.py

The token belongs to a bot application created in the developer portal.
LARIXY_ORIGIN is only needed for self-hosted instances.
"""

import asyncio
import os

from larixy import Client, Message


async def main() -> None:
    token = os.environ["LARIXY_BOT_TOKEN"]
    origin = os.environ.get("LARIXY_ORIGIN")
    client = Client(token=token, origin=origin)

    @client.on("ready")
    async def on_ready(c: Client) -> None:
        print(f"Logged in as {c.user.username if c.user else '?'}")

    @client.on("message_create")
    async def on_message(message: Message) -> None:
        # Skip messages from bots (including this one) so bots never loop.
        if message.author is not None and message.author.bot:
            return
        if message.content == "!ping":
            await message.reply("Pong!")

    try:
        await client.start()
    finally:
        await client.close()


if __name__ == "__main__":
    asyncio.run(main())
