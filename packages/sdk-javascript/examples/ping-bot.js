// SPDX-License-Identifier: Apache-2.0
//
// The !ping bot from the developer guide, in plain JavaScript.
//
//   LARIXY_BOT_TOKEN=... node examples/ping-bot.js
//
import {Client} from '../src/index.js';

const client = new Client({token: process.env.LARIXY_BOT_TOKEN});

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
