# larixy — the JavaScript SDK for Larixy

The official SDK for building Larixy bots and tools in **plain JavaScript**: no TypeScript, no build step, no runtime dependencies. ESM only, Node.js 20 or newer.

It is the JavaScript sibling of the TypeScript SDK (`@larixy/sdk`): same client, same REST resources, same gateway behavior, plus first-class support for Components V2 — buttons, select menus, modals, and interactions.

## Install

```sh
npm install larixy
```

> Node.js 20 note: REST works out of the box (global `fetch`), but Node 20 has no global `WebSocket`. Pass one in the client options — for example from the `ws` package: `new Client({token, webSocket: (url) => new WebSocket(url)})`. Node.js 21+ ships a global WebSocket and needs nothing extra.

## Quickstart: the !ping bot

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

Runnable versions live in [`examples/`](./examples): `ping-bot.js` and `components-bot.js`.

Invite the bot to a server with the invite URL helper:

```js
import {inviteUrl, PermissionFlags} from 'larixy';

inviteUrl({
  clientId: '1574794172777365504',
  permissions: [PermissionFlags.SEND_MESSAGES, PermissionFlags.EMBED_LINKS],
});
// https://larixy.xyz/oauth2/authorize?client_id=...&scope=bot&permissions=18432
```

## Components, modals, and interactions

Messages can carry components; the gateway delivers `interactionCreate` for every click, choice, and modal submit.

```js
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyles,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyles,
} from 'larixy';

// Send a message with a button:
const row = new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('encuesta:abrir').setLabel('Responder').setStyle(ButtonStyles.Primary),
);
await channel.send({content: '¿Tienes un minuto?', components: [row]});

// A click arrives as an interaction; answer it by opening a modal:
client.on('interactionCreate', async (interaction) => {
  if (interaction.isButton() && interaction.customId === 'encuesta:abrir') {
    await interaction.showModal(
      new ModalBuilder()
        .setCustomId('encuesta:enviar')
        .setTitle('Encuesta rápida')
        .addTextInput(
          new TextInputBuilder().setCustomId('nombre').setLabel('Tu nombre').setRequired(true),
        ),
    );
  }
});

// The submit arrives as its own event; read values by custom_id:
client.on('modalSubmit', async (interaction) => {
  if (interaction.customId !== 'encuesta:enviar') return;
  const nombre = interaction.getTextInputValue('nombre');
  await interaction.reply({content: `¡Gracias, ${nombre}!`, ephemeral: true});
});
```

An interaction takes exactly **one** initial response:

| Method | Effect |
| --- | --- |
| `reply(options)` | New message (add `ephemeral: true` to show it only to the user who interacted) |
| `deferReply()` | "Thinking" state; answer later with `editReply()` (a deferred response carries no payload, so it cannot start out ephemeral) |
| `deferUpdate()` | Silent acknowledgement; the source message stays untouched |
| `update(options)` | Edit the message that carried the component |
| `showModal(modal)` | Open a modal (not valid as the answer to a modal submit) |

Afterwards, while the interaction token lives (15 minutes): `editReply()` and `followUp()`.

## The client

`new Client({token})` wires a REST client (`client.rest`) and a gateway client (`client.gateway`) together and keeps an entity cache fed by gateway events.

Events: `ready`, `resumed`, `messageCreate`, `messageUpdate`, `messageDelete`, `messageReactionAdd`, `guildCreate`, `guildUpdate`, `guildDelete`, `guildMemberAdd`, `guildMemberUpdate`, `guildMemberRemove`, `channelCreate`, `channelUpdate`, `channelDelete`, `interactionCreate`, `modalSubmit`, `raw` (every dispatch, before wrapping), `disconnected`, `reconnecting`, `error`.

Entities wrap the raw payloads (the payload stays on `.raw`):

- `Message` — `reply()`, `edit()`, `delete()`, `react()`, `unreact()`, `pin()`, `unpin()`, `crosspost()`
- `Channel` — `send()`, `fetchMessage()`, `sendTyping()`, `delete()`
- `Guild` — cached `channels` / `roles` / `members`, `fetchMember()`, `leave()`, feature flags (`features`, `verified`, `partnered`, `discoverable`, `vanityUrlCode`, `badgeIds`)
- `GuildMember` — `kick()`, `ban()`, `unban()`, `timeout()`, `setNick()`, `addRole()`, `removeRole()`, `permissions()`, `hasPermission()`
- `User` — `createDM()`, `send()`
- `Interaction` / `ModalSubmitInteraction` — see above

Client options: `token`, `origin` (self-hosted instance; default `https://larixy.xyz`), `baseUrl` (skip REST discovery), `gatewayUrl` (skip `/gateway/bot`), `fetch`, `webSocket`, `presence`, `flags`, `ignoredEvents`, `cache` (default `true`), `reconnect`.

## Subpaths

| Import | Contents |
| --- | --- |
| `larixy` | `Client`, entities, builders, errors, protocol constants |
| `larixy/rest` | `RESTClient` and resources (`users`, `guilds`, `channels`, `messages`, `invites`, `webhooks`, `discovery`, `interactions`), `LarixyAPIError`, `LarixyRateLimitError`, rate-limit machinery |
| `larixy/gateway` | `GatewayClient`, `GatewayError`, `GatewayCloseError`, `Emitter` |
| `larixy/builders` | `EmbedBuilder`, `ButtonBuilder`, `SelectMenuBuilder`, `ActionRowBuilder`, `ModalBuilder`, `TextInputBuilder`, layout builders, `PermissionsBitField`, `PermissionFlags`, `inviteUrl` |
| `larixy/types` | `GatewayOpcodes`, `GatewayCloseCodes`, `GATEWAY_EVENTS`, `ComponentTypes`, `ButtonStyles`, `TextInputStyles`, `InteractionTypes`, `InteractionCallbackTypes`, `MessageFlags`, `GuildFeatures` |

## REST behavior

- The base URL is discovered from `GET {origin}/.well-known/larixy`, falling back to `{origin}/api/v1`; an explicit `baseUrl` skips discovery.
- Requests are serialized per rate-limit bucket. `429` responses are absorbed (up to 5) honoring `retry_after`; server errors and network failures are retried only for idempotent methods — a message send is never blindly retried.
- Errors surface as `LarixyAPIError` (with the API's `code`, per-field errors, and slowmode detection) and `LarixyRateLimitError`.
- Message attachments use the presigned-upload flow, with a multipart fallback when the instance has it disabled.

## Gateway behavior

Hello → identify (or resume with `session_id` + sequence) → heartbeats with zombie detection → reconnect with exponential backoff and jitter. Fatal close codes (for example 4004, authentication failed) stop the client instead of looping. Sessions must resume within 60 seconds of a disconnect.

## Parity with `@larixy/sdk` (TypeScript)

| Area | `larixy` (this package) | `@larixy/sdk` |
| --- | --- | --- |
| Language / build | Plain ESM JavaScript, zero build step, JSDoc types | TypeScript with generated OpenAPI types |
| Runtime dependencies | None (global `fetch`; global or injected `WebSocket`) | None |
| Bot client, events, entity cache | Yes | Yes |
| REST resources (users, guilds, channels, messages, invites, webhooks, discovery) | Yes | Yes |
| Rate limiting (per-bucket queues, 429 absorb, idempotent-only retries) | Yes | Yes |
| Gateway (identify, resume, heartbeat, backoff, fatal closes) | Yes | Yes |
| Embed / permissions / invite builders | Yes | Yes |
| Components (buttons, selects, action rows, layout components) | Yes | Yes |
| Interactions (reply, defer, update, follow-ups) | Yes | Yes |
| Modals and modal submits | Yes | Yes |
| Rich Presence (`ActivityBuilder`, `presenceError`, rate-limit retry) | Yes | Yes |
| Package name | `larixy` | `@larixy/sdk` |

## Rich Presence

Bots can publish one activity (V1: playing/listening/watching/
competing, text only) on their session presence. Omitting
`activities` leaves it unchanged; `activities: []` clears it.
Non-fatal rejections arrive as the `presenceError` client event
(`PRESENCE_ERROR` on the gateway client); on `rate_limited` the SDK
waits `retry_after` and sends only the latest requested presence.
See `examples/rich-presence-bot.js`.

```js
import {ActivityBuilder} from 'larixy';

client.setPresence({
	status: 'online',
	activities: [
		ActivityBuilder.playing('Valorant')
			.setDetails('En partida competitiva')
			.setState('En grupo de 3')
			.setStartTimestamp(Date.now()),
	],
});
// Later, to clear it: client.setPresence({status: 'online', activities: []});
```

## Tests

Offline smoke tests (Node's built-in test runner, no network):

```sh
npm test
```

They cover builder serialization, the permissions bitfield, gateway payload handling (identify, heartbeat, resume, fatal closes), and an end-to-end interaction flow against a fake gateway and a stub `fetch`.

## License

Apache-2.0. Design decisions and unverified API assumptions are documented in [NOTES.md](./NOTES.md).
