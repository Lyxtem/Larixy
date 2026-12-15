---
# SPDX-License-Identifier: AGPL-3.0-or-later
title: JavaScript SDK reference
description: Reference for the Larixy JavaScript SDK — the bot client, events, entities, REST resources, gateway client, builders and errors in plain ESM.
---

The official JavaScript SDK for Larixy, licensed under Apache-2.0: the same client, REST resources and gateway behavior as the [TypeScript SDK](/bots/sdk/), in plain JavaScript — no TypeScript, no build step, no runtime dependencies. ESM only, Node.js 20 or newer. Components V2 (buttons, select menus, modals, ephemeral replies, deferred and update responses) is fully supported.

While the package is being validated it is distributed from the repository source tree (`packages/sdk-javascript`); an npm release is planned. From a checkout, depend on the folder directly or run the examples in place.

Node.js 20 note: REST works out of the box (global `fetch`), but Node 20 has no global `WebSocket`. Pass one in the client options — for example from the `ws` package: `new Client({token, webSocket: (url) => new WebSocket(url)})`. Node.js 21+ ships a global WebSocket and needs nothing extra.

The [guide](/bots/your-first-bot/) is the fastest way to a running bot in TypeScript; this page is the JavaScript reference. See also the [Python SDK reference](/bots/sdk-python/). Publishing a bot activity is covered in [Rich Presence](/bots/rich-presence/).

| Import | Contents |
| --- | --- |
| `larixy` | The high-level bot `Client`, entities, cache and builders |
| `larixy/rest` | The rate-limit-aware `RESTClient` and typed errors |
| `larixy/gateway` | The low-level `GatewayClient` |
| `larixy/builders` | `EmbedBuilder`, the component and modal builders, `PermissionsBitField`, `inviteUrl` |
| `larixy/types` | Gateway, component, interaction and guild-feature catalogs |

## The bot client

```js
import {Client} from 'larixy';

const client = new Client({token: process.env.LARIXY_BOT_TOKEN});

client.on('ready', () => {
  console.log(`Connected as ${client.user?.username}`);
});

client.on('messageCreate', async (message) => {
  if (message.authorId === client.user?.id) return; // never answer yourself
  if (message.content === '!ping') {
    await message.reply('Pong!');
  }
});

await client.login();
```

Client options: `token`, `origin` (self-hosted instance; default `https://larixy.xyz`), `baseUrl` (skip REST discovery), `gatewayUrl` (skip `/gateway/bot`), `fetch`, `webSocket`, `presence`, `flags`, `ignoredEvents`, `cache` (default `true`) and `reconnect`. There are no gateway intents: a bot receives the events its guilds generate, and `ignoredEvents` filters the ones it does not need.

### Events

`ready`, `resumed`, `messageCreate`, `messageUpdate`, `messageDelete`, `messageReactionAdd`, `guildCreate`, `guildUpdate`, `guildDelete`, `guildMemberAdd`, `guildMemberUpdate`, `guildMemberRemove`, `channelCreate`, `channelUpdate`, `channelDelete`, `interactionCreate`, `modalSubmit`, `raw` (every dispatch, before wrapping), `disconnected`, `reconnecting` and `error`.

### Cache and entities

Entities wrap the raw payloads (the payload stays on `.raw`):

- `Message` — `reply()`, `edit()`, `delete()`, `react()`, `unreact()`, `pin()`, `unpin()`, `crosspost()`
- `Channel` — `send()`, `fetchMessage()`, `sendTyping()`, `delete()`
- `Guild` — cached `channels` / `roles` / `members`, `fetchMember()`, `leave()`, feature flags (`features`, `hasFeature()`, `verified`, `partnered`, `discoverable`, `vanityUrlCode`, `badgeIds`)
- `GuildMember` — `kick()`, `ban()`, `unban()`, `timeout()`, `setNick()`, `addRole()`, `removeRole()`, `permissions()`, `hasPermission()`
- `User` — `createDM()`, `send()`
- `Interaction` / `ModalSubmitInteraction` — see Interactions below

## REST client

`client.rest` groups the API by resource (`users`, `guilds`, `channels`, `messages`, `invites`, `webhooks`, `discovery`, `interactions`). Rate limiting, retries and discovery behave identically to the TypeScript SDK: per-bucket serialized queues, 429s absorbed up to 5 times using the body's `retry_after`, global-scope pauses, 5xx/network retries only for idempotent methods, and a message send is never blindly retried.

### Errors and rate limits

API errors carry a string `code` (for example `UNKNOWN_INTERACTION`); there is no numeric error code. Slowmode surfaces as a 400 with code `SLOWMODE_RATE_LIMITED`, not a 429.

## Gateway client

`larixy/gateway` exposes the low-level `GatewayClient`: identify, heartbeat, resume within the 60 s window, zombie-connection detection on missed heartbeat ACKs, and reconnect with backoff. The gateway URL resolves via `/gateway/bot` with discovery fallback.

## Builders

### Embeds

`EmbedBuilder` builds message embeds with title, description, fields, author, footer, images and color, validating the documented limits locally.

### Message components

```js
import {ActionRowBuilder, ButtonBuilder, ButtonStyles} from 'larixy';

const row = new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('survey:open').setLabel('Take the survey').setStyle(ButtonStyles.Primary),
);
await channel.send({content: 'Got a minute?', components: [row]});
```

The component catalog is exactly action rows, buttons, string selects, text inputs, text displays, separators and containers. Button styles are 1–5. Verified limits the builders enforce: button label ≤ 80, options ≤ 25, placeholder ≤ 150, `custom_id` 1–100, classic mode ≤ 5 top-level action rows, ≤ 40 components total, and a string select alone in its action row. A `custom_id` starting with the reserved `larixy:` prefix is rejected by the server.

### Modals

```js
import {ModalBuilder, TextInputBuilder} from 'larixy';

await interaction.showModal(
  new ModalBuilder()
    .setCustomId('survey:submit')
    .setTitle('Quick survey')
    .addTextInput(
      new TextInputBuilder().setCustomId('name').setLabel('Your name').setRequired(true),
    ),
);
```

A modal's components are action rows holding exactly one text input each, and the input carries its own `label`. `ModalBuilder.addTextInput()` wraps each input in its own row for you.

## Interactions

Messages can carry components; the gateway delivers `interactionCreate` for every click, choice and modal submit. An interaction takes exactly one initial response:

| Method | Effect |
| --- | --- |
| `reply(options)` | New message (add `ephemeral: true` to show it only to the user who interacted) |
| `deferReply()` | "Thinking" state; answer later with `editReply()` (a deferred response carries no payload, so it cannot start out ephemeral) |
| `deferUpdate()` | Silent acknowledgement; the source message stays untouched |
| `update(options)` | Edit the message that carried the component |
| `showModal(modal)` | Open a modal (not valid as the answer to a modal submit) |

Afterwards, while the interaction token lives (15 minutes), use `editReply()` and `followUp()`. Modal submits arrive as their own `modalSubmit` event; read values by `custom_id` with `getTextInputValue()` / `textValues`.

```js
client.on('modalSubmit', async (interaction) => {
  if (interaction.customId !== 'survey:submit') return;
  const name = interaction.getTextInputValue('name');
  await interaction.reply({content: `Thanks, ${name}!`, ephemeral: true});
});
```

### Permissions

`PermissionsBitField` and `PermissionFlags` mirror the TypeScript SDK: permission bitfields serialize as decimal strings, exactly as the API sends them, and guild/channel permission computation includes channel overwrites.

### Invite URLs

```js
import {inviteUrl, PermissionFlags} from 'larixy';

inviteUrl({
  clientId: '1574794172777365504',
  permissions: [PermissionFlags.SEND_MESSAGES, PermissionFlags.EMBED_LINKS],
});
// https://larixy.xyz/oauth2/authorize?client_id=...&scope=bot&permissions=18432
```

## Types

`larixy/types` holds the catalogs: gateway opcodes, events and close codes, component and interaction types, message flags, `GuildFeatures` and the permission flags. Types are JSDoc only; there is no generated OpenAPI type layer in the JavaScript package.
