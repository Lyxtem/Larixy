---
# SPDX-License-Identifier: AGPL-3.0-or-later
title: Python SDK reference
description: Reference for the Larixy Python SDK — the async bot client, events, entities, REST resources, gateway client, builders and errors.
---

The official Python SDK for Larixy, licensed under Apache-2.0. It mirrors the [TypeScript SDK](/bots/sdk/): a high-level bot `Client` with an entity cache, a rate-limit-aware REST client, a low-level gateway WebSocket client, and builders for embeds, message components, modals and permission bitfields. Components V2 (buttons, select menus, modals, ephemeral replies, deferred and update responses) is fully supported.

It requires Python 3.11 or newer and is async-first on `asyncio`, built on `httpx` (REST) and `websockets` (gateway). IDs are [snowflakes](/snowflakes/), always `str`, never `int`.

While the package is being validated it is distributed from the repository source tree (`packages/sdk-python`); a PyPI release is planned. Install from a checkout:

```sh
pip install -e packages/sdk-python
```

The [guide](/bots/your-first-bot/) is the fastest way to a running bot in TypeScript; this page is the Python reference. See also the [JavaScript SDK reference](/bots/sdk-javascript/). Publishing a bot activity is covered in [Rich Presence](/bots/rich-presence/).

| Module | Contents |
| --- | --- |
| `larixy` | `Client`, entities (`Message`, `Channel`, `Guild`, `GuildMember`, `User`, `Role`, `Interaction`), `ClientCache`, builders, errors |
| `larixy.rest` | `RESTClient` with resource clients: `users`, `guilds`, `channels`, `messages`, `invites`, `webhooks`, `discovery`, `interactions` |
| `larixy.gateway` | `GatewayClient`: connect, identify, heartbeat, resume, reconnect with backoff |
| `larixy.builders` | `EmbedBuilder`, component builders, `ModalBuilder`/`TextInput`, `PermissionsBitField`, `invite_url` |
| `larixy.types` | Gateway opcodes/events/close codes, interaction and component types, message flags, guild features (`GuildFeature`), permission catalog |
| `larixy.errors` | `LarixyAPIError`, `LarixyRateLimitError` (with `retry_after`), `GatewayError`, `GatewayCloseError` |

## The bot client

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

Handlers registered with `@client.on(...)` may be plain functions or coroutines; coroutine handlers are awaited by the dispatcher. There are no gateway intents: a bot receives the events its guilds generate, and `ignored_events` filters the ones it does not need. The `raw` event delivers every gateway dispatch, including events the entity layer does not wrap.

### Cache and entities

Entities wrap the raw payloads and expose the common actions: `Message.reply()`, `Channel.send()`, `GuildMember.kick()`/`ban()`/`timeout()`, `User.create_dm()`, and computed guild/channel permissions. `Guild` also exposes its feature flags read-only: `features`, `has_feature()`, `verified`, `partnered`, `discoverable`, `vanity_url_code` and `badge_ids`.

## REST client

`client.rest` groups the API by resource (`users`, `guilds`, `channels`, `messages`, `invites`, `webhooks`, `discovery`, `interactions`). The transport discovers the API via `GET {origin}/.well-known/larixy` with fallback to `{origin}/api/v1`, sends `Authorization: Bot <token>`, and absorbs 429s per bucket using the body's `retry_after`; global limits pause all queues. Idempotent requests retry on 5xx/network errors; a message send is never blindly retried. Uploads follow the plan/PUT/complete flow, with a direct multipart fallback.

### Errors and rate limits

API errors raise `LarixyAPIError` with a string `code` (for example `UNKNOWN_INTERACTION`); rate limits raise `LarixyRateLimitError` with `retry_after`. Slowmode surfaces as a 400 with code `SLOWMODE_RATE_LIMITED`, not a 429.

## Gateway client

`larixy.gateway.GatewayClient` is the low-level WebSocket client: HELLO starts heartbeats, it resumes when a session and sequence exist and identifies otherwise, a missed heartbeat ACK closes the zombie connection to force a resume, and reconnects back off from 1 s to a 30 s cap. Identify sends the token raw (no `Bot ` prefix) and has no intents field.

## Builders

### Embeds

`EmbedBuilder` builds message embeds with title, description, fields, author, footer, images and color, validating the documented limits locally.

### Message components

```python
from larixy import ActionRow, Button

await channel.send({
    "content": "Tell us what you think:",
    "components": [ActionRow(Button("survey:open", label="Take the survey", style=1))],
})
```

The component catalog is exactly action rows, buttons, string selects, text inputs, text displays, separators and containers. Button styles are 1–5. An action row holds at most 5 components, and a string select must be its row's only component. A `custom_id` starting with the reserved `larixy:` prefix is rejected by the server.

### Modals

```python
from larixy import ModalBuilder, TextInput

modal = (
    ModalBuilder("survey:submit", "Quick survey")
    .add_text_input(TextInput("survey:name", "Your name", max_length=50))
)
await interaction.show_modal(modal)
```

A modal's components are 1–5 action rows, each holding exactly one text input, and the input carries its own `label`. `ModalBuilder.add_text_input()` wraps each input in its own row for you.

## Interactions

An interaction's first answer is one-shot: `reply()`, `defer()`, `defer_update()`, `update()` or `show_modal()`; a second call raises `AlreadyRespondedError`. There is no shorter deadline: the interaction token stays valid for 15 minutes. A deferred response carries no payload and cannot start out ephemeral. After deferring, fill the answer in with `edit_original()`; send extras with `followup()`. Modal submits arrive through `modal_submit` (and `interaction_create`), with flattened values via `modal_value()` / `modal_values()`.

```python
@client.on("modal_submit")
async def on_submit(interaction):
    name = interaction.modal_value("survey:name")
    await interaction.reply(f"Thanks, {name}!", ephemeral=True)
```

### Permissions

`PermissionsBitField` resolves ints, decimal strings, flag names and iterables, and `serialize()` returns the decimal string the API expects. Guild/channel permission computation mirrors the TypeScript SDK, including channel overwrites.

### Invite URLs

`larixy.builders.invite_url` builds the bot invite URL from a client ID and a permission set.

## Types

`larixy.types` holds the catalogs: gateway opcodes, events and close codes, component and interaction types, message flags, `GuildFeature` and the permission flags. Unknown future guild features pass through as plain strings.
