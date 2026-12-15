---
# SPDX-License-Identifier: AGPL-3.0-or-later
title: TypeScript SDK reference
description: Reference for @larixy/sdk — the bot client, events, entities, REST resources, gateway client, builders and errors.
---

`@larixy/sdk` is the official TypeScript SDK for Larixy, licensed under Apache-2.0. It is one package with submodules by import path:

| Import | Contents |
| --- | --- |
| `@larixy/sdk` | The high-level bot `Client`, entities, cache and builders |
| `@larixy/sdk/rest` | The rate-limit-aware `RESTClient` and typed errors |
| `@larixy/sdk/gateway` | The low-level `GatewayClient` |
| `@larixy/sdk/types` | API and gateway types, including the generated REST types |
| `@larixy/sdk/builders` | `EmbedBuilder`, the component and modal builders, `PermissionsBitField`, `inviteUrl` |

It runs on Node.js 20 or newer with no runtime dependencies: REST uses the global `fetch`, and the gateway uses the global `WebSocket` where one exists (Node.js 21+). On Node.js 20, pass a `webSocket` factory — for example from the `ws` package — in the client options. IDs are [snowflakes](/snowflakes/), typed as branded strings, and permissions are `bigint` bitfields serialized as decimal strings, exactly as the API sends them.

While the SDK is being validated it is distributed through GitHub Packages; see [Your first bot](/bots/your-first-bot/) for the registry setup. The [guide](/bots/your-first-bot/) is the fastest way to a running bot; this page is the reference. Building in another language? See the [Python SDK reference](/bots/sdk-python/) and the [JavaScript SDK reference](/bots/sdk-javascript/).

## The bot client

```ts
import {Client} from '@larixy/sdk';

const client = new Client({
	token: process.env.LARIXY_BOT_TOKEN!,
	// origin: 'https://larixy.xyz', // for a self-hosted instance
	// ignoredEvents: ['TYPING_START'], // events the gateway should not send
	// cache: false, // disable the entity cache
});
await client.login();
```

`login()` connects the gateway and resolves once the session is ready. The client exposes `client.rest` (a `RESTClient`), `client.gateway` (a `GatewayClient`), `client.cache`, and `client.user`, the bot's own user, set when the session becomes ready. `client.setPresence(...)` updates the bot's presence — including its [Rich Presence](/bots/rich-presence/) activity, with non-fatal rejections on the `presenceError` event — and `client.destroy()` closes everything.

### Events

Wrapped events hand you entities, not raw payloads:

| Event | Payload | Meaning |
| --- | --- | --- |
| `ready` | `Client` | The session is ready; the initial guild burst may still follow |
| `resumed` | `Client` | A dropped session resumed |
| `messageCreate` | `Message` | A message was created |
| `interactionCreate` | `Interaction` | A user used a component on one of the bot's messages, or submitted a modal |
| `messageUpdate` | `Message` | A message was edited |
| `messageDelete` | `{id, channelId, guildId?}` | A message was deleted |
| `messageReactionAdd` | reaction payload | A reaction was added |
| `guildCreate` | `Guild` | The bot joined a guild, or a guild from the initial burst |
| `guildUpdate` | `Guild` | A guild changed |
| `guildDelete` | `{id, unavailable}` | The bot left a guild, or it became unavailable |
| `guildMemberAdd` | `GuildMember` | A member joined |
| `guildMemberUpdate` | `GuildMember` | A member changed |
| `guildMemberRemove` | `{guildId, user}` | A member left or was removed |
| `channelCreate` / `channelUpdate` / `channelDelete` | `Channel` | A channel changed |
| `raw` | `{t, d}` | Every gateway dispatch, untouched, before wrapping |
| `disconnected` | `{code, reason, fatal}` | The gateway connection closed |
| `reconnecting` | `{attempt, delayMs}` | A reconnect was scheduled |
| `error` | `Error` | A non-fatal error |

Events the SDK does not wrap yet still arrive through `raw`, with `t` set to the [gateway event name](/gateway/events/).

### Cache and entities

Gateway events feed a cache you can read at any time: `client.cache.guilds`, `.channels`, `.users`, `.roles` and `.members`. Entities wrap the raw API objects — the raw payload is always available as `.raw` — and carry the actions you expect:

- `Message`: `reply`, `edit`, `delete`, `react`, `unreact`, `pin`, `unpin`, `crosspost`, plus `content`, `author`, `embeds` and `createdAt`.
- `Interaction`: `reply`, `deferReply`, `deferUpdate`, `update`, `showModal`, `editReply` and `followUp`, plus `customId`, `componentType`, `values`, and `fields` / `getTextInputValue` for modal submissions. See [Interactions](#interactions).
- `Channel`: `send`, `fetchMessage`, `sendTyping`, `delete`.
- `Guild`: `fetchChannels`, `fetchRoles`, `fetchMember`, `leave`, and cache-backed accessors.
- `GuildMember`: `timeout`, `kick`, `ban` and `permissions()`.
- `User`: `createDM` and `send`.

The client also computes permissions for you: `client.computeGuildPermissions(member)` resolves a member's guild-wide permissions (the guild owner and administrators get everything), and `client.computeChannelPermissions(member, channel)` applies the channel's overwrites on top.

## REST client

```ts
import {RESTClient} from '@larixy/sdk/rest';

const rest = new RESTClient({token});
const me = await rest.users.getCurrentUser();
await rest.messages.send(channelId, {content: 'Hello!'});
```

Resources group the routes: `users`, `guilds`, `channels`, `messages`, `invites`, `webhooks`, `discovery` and `interactions`. The `interactions` resource carries the raw [interaction endpoints](/http-api/interactions/): `callback(id, token, body)`, `editOriginal(id, token, body)` and `followUp(id, token, body)`; the `Interaction` entity wraps them. Method names and bodies are typed from the instance's OpenAPI document, so a wrong field is a compile error. `rest.request<T>(...)` is the typed escape hatch for routes without a dedicated method, and `rest.getGatewayBot()` returns the gateway URL and recommended shard count.

Sending files goes through `messages.send(channelId, {content, files})`: the SDK runs the presigned upload flow (plan, upload the parts, complete) for you, and falls back to a direct multipart send when uploads are temporarily disabled on the instance.

### Errors and rate limits

Every failed request throws. `LarixyAPIError` carries the HTTP `status`, the machine-readable `code`, a human `message` and per-field `errors`. A `429` throws `LarixyRateLimitError` with `retryAfter`, `global` and `scope` — but you will rarely see one: the transport queues requests per rate-limit bucket, pauses everything on a global limit, and retries `429`s and idempotent `5xx`s with backoff. Non-idempotent requests, such as sending a message, are never retried blindly, so a flaky network cannot post twice. Note that slowmode is not a `429`: it is a `400` with code `SLOWMODE_RATE_LIMITED` and a `retry_after` in the body.

## Gateway client

```ts
import {GatewayClient} from '@larixy/sdk/gateway';

const gateway = new GatewayClient({token});
gateway.on('MESSAGE_CREATE', (payload) => {/* raw dispatch */});
await gateway.connect();
```

The low-level client handles the [connection lifecycle](/gateway/overview/) for you: hello, heartbeats, zombie detection, identify, resume within the session window, and reconnect with exponential backoff. Fatal close codes — an invalid token, for example — surface as a `disconnected` event with `fatal: true` instead of an endless retry loop. It also exposes the gateway commands as methods: `updatePresence`, `requestGuildMembers`, `lazyRequest` and `updateVoiceState`. The gateway URL is resolved through `GET /gateway/bot`; the client appends the API version and encoding parameters the gateway requires.

## Builders

### Embeds

```ts
import {EmbedBuilder} from '@larixy/sdk';

const embed = new EmbedBuilder()
	.setTitle('Release day')
	.setDescription('Version 2 is out.')
	.setColor('#5865F2')
	.addField('Downloads', '[Get it](https://larixy.xyz/downloads)')
	.setTimestamp();

await channel.send({embeds: [embed]});
```

### Message components

```ts
import {ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder} from '@larixy/sdk';

const row = new ActionRowBuilder().addComponents(
	new ButtonBuilder().setCustomId('poll:close').setLabel('Close poll').setStyle(1),
);
const menu = new ActionRowBuilder().addComponents(
	new StringSelectMenuBuilder()
		.setCustomId('poll:vote')
		.setPlaceholder('Choose an entry')
		.addOptions(
			{label: 'Ada', value: 'ada'},
			{label: 'Grace', value: 'grace'},
		),
);

await channel.send({components: [menu, row]});
```

The builders cover the whole [component model](/http-api/messages/#message-components): `ButtonBuilder` (`setStyle`, `setCustomId`, `setLabel`, `setURL`, `setEmoji`, `setDisabled`), `StringSelectMenuBuilder` and `StringSelectMenuOptionBuilder`, `ActionRowBuilder`, and for the V2 layout `ContainerBuilder`, `TextDisplayBuilder` and `SeparatorBuilder`. Every builder has a matching `…ToJSON` function, and `componentToJSON` converts any of them.

### Modals

```ts
import {ActionRowBuilder, ModalBuilder, TextInputBuilder} from '@larixy/sdk';

client.on('interactionCreate', async (interaction) => {
	if (interaction.customId === 'feedback:open') {
		await interaction.showModal(
			new ModalBuilder()
				.setCustomId('feedback')
				.setTitle('Feedback')
				.addComponents(
					new ActionRowBuilder().addComponents(
						new TextInputBuilder()
							.setCustomId('comment')
							.setLabel('Your comment')
							.setStyle(2)
							.setRequired(false),
					),
				),
		);
	}
	if (interaction.isModalSubmit()) {
		await interaction.reply({content: `Thanks: ${interaction.getTextInputValue('comment') ?? ''}`, ephemeral: true});
	}
});
```

`TextInputBuilder` has `setCustomId`, `setStyle` (1 short, 2 paragraph), `setLabel`, `setMinLength`, `setMaxLength`, `setRequired`, `setValue` and `setPlaceholder`. There is deliberately no `setDisabled`: the API does not accept disabled text inputs.

## Interactions

The client wraps [Interaction Create](/gateway/events/#interaction-create) as the `interactionCreate` event, handing you an `Interaction` entity. Its getters mirror the payload: `id`, `token`, `type`, `customId`, `componentType` (`2` for a button, `3` for a string select, `undefined` for a modal submit), `values` (the chosen select options), `channelId`, `guildId`, `message`, `user` and `member`. `isButton()`, `isStringSelect()` and `isModalSubmit()` narrow the kind. For a modal submission, `fields` is a `Map` of the submitted values keyed by each input's `custom_id`, and `getTextInputValue(customId)` reads one directly.

An interaction gets exactly one initial response, within its 15-minute token lifetime:

| Method | Callback type | Meaning |
| --- | --- | --- |
| `reply(options)` | 4 | Answer with a message; `ephemeral: true` shows it only to the user who interacted |
| `deferReply()` | 5 | Acknowledge now; the first `editReply` creates the answer |
| `deferUpdate()` | 6 | Acknowledge now; the first `editReply` replaces the original message |
| `update(options)` | 7 | Answer by editing the message that carries the component |
| `showModal(modal)` | 9 | Answer by opening a modal; the submission arrives as a new `interactionCreate` of type 5 |

Afterwards, `editReply(options)` edits the initial response (the `@original` message) and `followUp(options)` sends additional messages, ephemeral ones included. The helpers call the interaction endpoints with the interaction's own ID and token; no bot token is involved. Response options accept builders anywhere raw component or embed JSON is accepted.

Ephemeral responses never arrive as `messageCreate`: they are not stored in the channel. Modal displays and ephemeral messages for the bot's own user are not wrapped as events; they still arrive through `raw` as `MODAL_CREATE` and `INTERACTION_EPHEMERAL_MESSAGE`.

### Permissions

```ts
import {PermissionsBitField, PermissionFlags} from '@larixy/sdk';

const permissions = new PermissionsBitField([PermissionFlags.SEND_MESSAGES, PermissionFlags.EMBED_LINKS]);
permissions.has(PermissionFlags.SEND_MESSAGES); // true
permissions.toString(); // the decimal string the API expects
```

`PermissionFlags` mirrors the API's permission bits. A bitfield can be resolved from a `bigint`, a decimal string, flag names, an array, or another bitfield, and `has` understands the administrator shortcut.

### Invite URLs

`inviteUrl({clientId, permissions, guildId})` builds the OAuth2 authorize URL for adding a bot to a guild, serializing the permissions for you. See the [guide](/bots/your-first-bot/) for a full example.

## Types

`@larixy/sdk/types` exports the API's types: component schemas generated from the instance's OpenAPI document, per-operation request and response types under the `Operations` namespace, and the handwritten gateway types — payloads, opcodes, close codes and the `GatewayEventMap` that ties every event name to its payload. Snowflakes are branded strings, so a channel ID cannot be passed where a user ID belongs by accident.


