# SPDX-License-Identifier: Apache-2.0
"""Rich Presence example: publish an activity on startup, clear it on
shutdown.

Setup:
    pip install -e ..
    LARIXY_BOT_TOKEN=... python examples/rich_presence_bot.py

Rich Presence V1 is bots-only, one activity per session. Omitting
``activities`` leaves it unchanged; ``activities: []`` clears it.
Non-fatal rejections arrive as ``presence_error``; on
``rate_limited`` the SDK waits ``retry_after`` and sends only the
latest requested presence.
"""

import asyncio
import os
import time

from larixy import ActivityBuilder, Client


async def main() -> None:
    token = os.environ["LARIXY_BOT_TOKEN"]
    origin = os.environ.get("LARIXY_ORIGIN")
    client = Client(token=token, origin=origin)
    started_ms = int(time.time() * 1000)

    @client.on("ready")
    async def on_ready(c: Client) -> None:
        print(f"Logged in as {c.user.username if c.user else '?'}")
        c.set_presence(
            {
                "status": "online",
                "activities": [
                    ActivityBuilder.playing("Valorant")
                    .set_details("En partida competitiva")
                    .set_state("En grupo de 3")
                    .set_start_timestamp(started_ms)
                    .set_end_timestamp(None)
                ],
            }
        )

    @client.on("presence_error")
    async def on_presence_error(error: dict) -> None:
        print(f"Presence error: {error.get('code')} {error.get('message')}")

    try:
        await client.start()
    finally:
        # Clear explicitly; disconnecting also removes the activity.
        try:
            client.set_presence({"status": "online", "activities": []})
        except Exception:
            pass
        await client.close()


if __name__ == "__main__":
    asyncio.run(main())
