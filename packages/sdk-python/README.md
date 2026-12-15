# larixy - the Python SDK for Larixy

The official Python SDK for the [Larixy](https://larixy.xyz) API and
gateway. It mirrors the TypeScript SDK (`@larixy/sdk` v1): a high-level
bot `Client` with an entity cache, a rate-limit-aware REST client, a
low-level gateway WebSocket client, and builders for embeds, message
components, modals, and permission bitfields. Components V2 (buttons,
select menus, modals, ephemeral replies, deferred and update responses)
is fully supported.

- Python 3.11+, async-first on `asyncio`.
- Reference docs for the API surface: <https://docs.larixy.xyz/bots/sdk/>
- Design notes, unverified details, and the parity checklist: [NOTES.md](NOTES.md)

## Install

```bash
pip install larixy
```

## Quick start (the guide bot)

```python
import asyncio
import os

from larixy import Client, Message

async def main() -> None:
    client = Client(token=os.environ["LARIXY_BOT_TOKEN"])

    @client.on("ready")
    async def on_ready(c: Client) -> None:
        print(f"Logged in as {c.user.username}")

    @client.on("message_create")
    async def on_message(message: Message) -> None:
        if message.author is not None and message.author.bot:
            return
        if message.content == "!ping":
            await message.reply("Pong!")

    await client.start()

asyncio.run(main())
```

See `examples/ping_bot.py` for the runnable version, and
`examples/components_bot.py` for a button -> modal -> ephemeral-reply flow.

## Components and modals

```python
from larixy import ActionRow, Button, ModalBuilder, TextInput

# Send a message with a button:
await channel.send({
    "content": "Tell us what you think:",
    "components": [ActionRow(Button("survey:open", label="Take the survey", style=1))],
})

# Answer the click by opening a modal:
@client.on("interaction_create")
async def on_interaction(interaction):
    if interaction.is_component and interaction.custom_id == "survey:open":
        modal = (
            ModalBuilder("survey:submit", "Quick survey")
            .add_text_input(TextInput("survey:name", "Your name", max_length=50))
        )
        await interaction.show_modal(modal)

# Answer the submit, visible only to the submitter:
@client.on("modal_submit")
async def on_submit(interaction):
    name = interaction.modal_value("survey:name")
    await interaction.reply(f"Thanks, {name}!", ephemeral=True)
```

An interaction's first answer is one-shot: `reply()`, `defer()`,
`defer_update()`, `update()`, or `show_modal()`. There is no shorter
deadline for it - the interaction token stays valid for 15 minutes, and
the answer can go out at any point in that window (users still expect a
quick reply). After deferring, fill the answer in with
`edit_original()`; send extras with `followup()`.

## Layout

| Module | Contents |
| --- | --- |
| `larixy` | `Client`, entities (`Message`, `Channel`, `Guild`, `GuildMember`, `User`, `Role`, `Interaction`), `ClientCache`, builders, errors |
| `larixy.rest` | `RESTClient` with resource clients: `users`, `guilds`, `channels`, `messages`, `invites`, `webhooks`, `discovery`, `interactions` |
| `larixy.gateway` | `GatewayClient`: connect, identify, heartbeat, resume, reconnect with backoff |
| `larixy.builders` | `EmbedBuilder`, component builders, `ModalBuilder`/`TextInput`, `PermissionsBitField`, `invite_url` |
| `larixy.types` | Gateway opcodes/events/close codes, interaction and component types, message flags, guild features (`GuildFeature`), permission catalog |
| `larixy.errors` | `LarixyAPIError`, `LarixyRateLimitError` (with `retry_after`), `GatewayError`, `GatewayCloseError` |

## Why httpx and websockets

- **httpx** for REST: a modern async HTTP client with connection pooling,
  timeouts, and - important for this SDK - a transport abstraction
  (`httpx.MockTransport`) that lets the whole REST layer be tested
  offline. It also gives precise control over retries: the SDK absorbs
  429s itself per bucket, so the client's automatic behavior must stay
  predictable.
- **websockets** for the gateway: a focused, asyncio-native WebSocket
  client library with explicit frame control, which the gateway state
  machine (HELLO -> IDENTIFY/RESUME, heartbeats, zombie detection,
  resumable reconnects) needs.
- **aiohttp was rejected**: it bundles both HTTP and WebSocket stacks,
  which would duplicate httpx on the REST side, and its session model is
  heavier than this SDK needs. Two small, single-purpose dependencies
  keep the failure modes separate and the install light.

## Errors

```python
from larixy import LarixyAPIError, LarixyRateLimitError

try:
    await channel.send("hello")
except LarixyRateLimitError as e:
    await asyncio.sleep(e.retry_after)   # seconds, from the API body
except LarixyAPIError as e:
    if e.is_slowmode:                    # slowmode is a 400, not a 429
        await asyncio.sleep(e.slowmode_retry_after)
    print(e.status, e.code, e.message, e.field_errors)
```

## Tests

Offline smoke tests (builder serialization, permission bitfield, gateway
payload encoding, REST transport and interaction callbacks through a
mock transport):

```bash
pip install -e .
python -m unittest discover -s tests -v
```

## License

Apache-2.0.

## Rich Presence

Bots can publish one activity (V1: playing/listening/watching/
competing, text only) on their session presence. Omitting
`activities` leaves it unchanged; `activities: []` clears it.
Non-fatal rejections arrive as the `presence_error` client event
(`PRESENCE_ERROR` on the gateway client); on `rate_limited` the SDK
waits `retry_after` and sends only the latest requested presence.
See `examples/rich_presence_bot.py`.

```python
import time
from larixy import ActivityBuilder

client.set_presence({
    "status": "online",
    "activities": [
        ActivityBuilder.playing("Valorant")
        .set_details("En partida competitiva")
        .set_state("En grupo de 3")
        .set_start_timestamp(int(time.time() * 1000))
    ],
})
# Later, to clear it: client.set_presence({"status": "online", "activities": []})
```
