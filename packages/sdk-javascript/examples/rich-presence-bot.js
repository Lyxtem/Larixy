// SPDX-License-Identifier: Apache-2.0
//
// Rich Presence example: publish an activity on startup, clear it on
// shutdown.
//
//   LARIXY_BOT_TOKEN=... node examples/rich-presence-bot.js
//
// Rich Presence V1 is bots-only, one activity per session. Omitting
// `activities` leaves it unchanged; `activities: []` clears it.
// Non-fatal rejections arrive as `presenceError`; on `rate_limited`
// the SDK waits `retry_after` and sends only the latest presence.

import {ActivityBuilder, Client} from '../src/index.js';

const client = new Client({token: process.env.LARIXY_BOT_TOKEN});
const startedMs = Date.now();

client.on('ready', () => {
	console.log(`Connected as ${client.user?.username}`);
	client.setPresence({
		status: 'online',
		activities: [
			ActivityBuilder.playing('Valorant')
				.setDetails('En partida competitiva')
				.setState('En grupo de 3')
				.setStartTimestamp(startedMs)
				.setEndTimestamp(null),
		],
	});
});

client.on('presenceError', (error) => {
	console.warn('Presence error:', error.code, error.message);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
	process.on(signal, () => {
		// Clear explicitly; disconnecting also removes the activity.
		try {
			client.setPresence({status: 'online', activities: []});
		} catch {
			// Socket already gone.
		}
		client.destroy();
		process.exit(0);
	});
}

await client.login();
