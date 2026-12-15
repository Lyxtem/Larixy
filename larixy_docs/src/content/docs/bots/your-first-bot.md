---
# SPDX-License-Identifier: AGPL-3.0-or-later
title: Your first bot
description: Create a bot application, invite it to a guild and answer your first command with the official TypeScript SDK.
---

A bot is a special user owned by an **application**. It connects to the [Gateway](/gateway/overview/) like a client does, receives events in real time, and acts through the [HTTP API](/http-api/). This guide takes you from an empty application to a bot that answers `!ping`, using the official TypeScript SDK, [`@larixy/sdk`](/bots/sdk/).

## 1. Create the application

1. Open your user settings in the app and go to the developer section.
2. Create a new application and give it a name. The application gets a **client ID** and a bot user.
3. Open the bot section of the application and copy the **token**.

Treat the token like a password: anyone who has it controls the bot. If it leaks, regenerate it from the same screen; the old one stops working.

## 2. Invite the bot to a guild

A bot joins a guild through the [OAuth2](/http-api/oauth2/) invite URL. Build one with the permissions your bot needs — never ask for administrator "just in case":

```ts
import {inviteUrl, PermissionFlags} from '@larixy/sdk';

const url = inviteUrl({
	clientId: 'YOUR_CLIENT_ID',
	permissions: [PermissionFlags.SEND_MESSAGES, PermissionFlags.EMBED_LINKS],
});
console.log(url);
```

Open the URL, pick a guild where you can manage integrations, and authorize. The bot appears in the member list, offline until you run it.

## 3. Install the SDK

The SDK needs Node.js 20 or newer. While the SDK is being validated it is distributed through GitHub Packages, so point the `@larixy` scope at that registry in your project's `.npmrc`:

```ini
@larixy:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=YOUR_GITHUB_TOKEN
```

The GitHub token only needs the `read:packages` scope. Then install:

```sh
npm install @larixy/sdk
```

## 4. Write the bot

```ts
import {Client} from '@larixy/sdk';

const client = new Client({token: process.env.LARIXY_BOT_TOKEN!});

client.on('ready', () => {
	console.log(`Connected as ${client.user?.username}`);
});

client.on('messageCreate', async (message) => {
	// Never answer yourself.
	if (message.authorId === client.user?.id) {
		return;
	}
	if (message.content === '!ping') {
		await message.reply('Pong!');
	}
});

await client.login();
```

There are no "intents" to enable: a bot receives the events its guilds generate. If you do not need a noisy event, pass `ignoredEvents` in the client options and the gateway will not send it.

## 5. Run it

```sh
LARIXY_BOT_TOKEN=your-token npx tsx bot.ts
```

The bot comes online in the guild. Type `!ping` in a channel it can read and it answers `Pong!` as a reply.

## Where to go next

- The [TypeScript SDK reference](/bots/sdk/) covers the client, events, entities, REST resources, embeds and permissions in detail.
- Prefer Python or plain JavaScript? The [Python SDK reference](/bots/sdk-python/) and [JavaScript SDK reference](/bots/sdk-javascript/) cover the same client, events and builders in those languages.
- [Rich Presence](/bots/rich-presence/) shows how to publish a "Playing …" activity with details, state and a timer.
- [Gateway events](/gateway/events/) lists everything the gateway can send, including the events the SDK does not wrap yet — those still arrive through the client's `raw` event.
- [Rate limits](/topics/rate-limits/) explains the limits a bot token lives under, and how the SDK's transport already respects them.
- Prefer no SDK? The same bot can be written with plain `fetch` and a WebSocket against the [HTTP API](/http-api/) and [Gateway](/gateway/overview/) references.

