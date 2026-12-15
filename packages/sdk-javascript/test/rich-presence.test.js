// SPDX-License-Identifier: Apache-2.0
// Rich Presence V1: builder limits, PRESENCE_ERROR, rate-limit retry.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {ActivityBuilder, activityToJSON} from '../src/builders/index.js';
import {GatewayClient} from '../src/gateway/index.js';
import {ActivityTypes, GATEWAY_EVENTS, GatewayOpcodes, PresenceErrorCodes} from '../src/types/index.js';

class FakeWebSocket {
	static instances = [];

	constructor(url) {
		this.url = url;
		this.readyState = 1;
		this.sent = [];
		this.listeners = new Map();
		FakeWebSocket.instances.push(this);
	}

	addEventListener(type, listener) {
		let set = this.listeners.get(type);
		if (!set) {
			set = new Set();
			this.listeners.set(type, set);
		}
		set.add(listener);
	}

	removeEventListener(type, listener) {
		this.listeners.get(type)?.delete(listener);
	}

	send(data) {
		this.sent.push(JSON.parse(data));
	}

	close(code = 1000, reason = '') {
		this.readyState = 3;
		queueMicrotask(() => this.#fire('close', {code, reason}));
	}

	serverMessage(payload) {
		this.#fire('message', {data: JSON.stringify(payload)});
	}

	#fire(type, event) {
		for (const listener of [...(this.listeners.get(type) ?? [])]) {
			listener(event);
		}
	}
}

const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

async function connectReady() {
	FakeWebSocket.instances = [];
	const client = new GatewayClient({
		token: 'test-token',
		url: 'wss://gateway.test/socket',
		webSocket: (url) => new FakeWebSocket(url),
		reconnect: {baseDelayMs: 5, maxDelayMs: 20},
	});
	const promise = client.connect();
	await tick();
	const socket = FakeWebSocket.instances.at(-1);
	socket.serverMessage({op: GatewayOpcodes.Hello, d: {heartbeat_interval: 60_000}});
	socket.serverMessage({
		op: GatewayOpcodes.Dispatch,
		t: 'READY',
		s: 1,
		d: {session_id: 'session-1', user: {id: '1', username: 'bot'}, guilds: []},
	});
	await promise;
	return {client, socket};
}

test('ActivityBuilder builds a playing activity and enforces V1 limits', () => {
	const start = Date.UTC(2026, 11, 14);
	assert.deepEqual(
		ActivityBuilder.playing('Valorant')
			.setDetails('En partida competitiva')
			.setState('En grupo de 3')
			.setStartTimestamp(start)
			.setEndTimestamp(null)
			.toJSON(),
		{
			type: ActivityTypes.Playing,
			name: 'Valorant',
			details: 'En partida competitiva',
			state: 'En grupo de 3',
			timestamps: {start, end: null},
		},
	);
	assert.equal(ActivityBuilder.listening('Spotify').toJSON().type, 2);
	assert.equal(ActivityBuilder.watching('Una película').toJSON().type, 3);
	assert.equal(ActivityBuilder.competing('Torneo').toJSON().type, 5);
	assert.throws(() => ActivityBuilder.playing('').toJSON(), RangeError);
	assert.throws(() => ActivityBuilder.playing('x'.repeat(65)).toJSON(), RangeError);
	assert.throws(() => ActivityBuilder.playing('Ok').setDetails('x'.repeat(129)), RangeError);
	assert.throws(() => ActivityBuilder.playing('Ok').setState('con\nsalto'), RangeError);
	assert.throws(
		() => ActivityBuilder.playing('Ok').setStartTimestamp(2000).setEndTimestamp(1000).toJSON(),
		RangeError,
	);
	const plain = {type: 0, name: 'Valorant'};
	assert.equal(activityToJSON(plain), plain);
	assert.ok(GATEWAY_EVENTS.includes('PRESENCE_ERROR'));
	assert.equal(PresenceErrorCodes.RateLimited, 'rate_limited');
});

test('PRESENCE_ERROR is emitted and ignored without a handler', async () => {
	const {client, socket} = await connectReady();
	socket.serverMessage({
		op: 0,
		t: 'PRESENCE_ERROR',
		s: 2,
		d: {code: 'invalid_activity', message: 'bad', applied: true},
	});
	const seen = [];
	client.on('PRESENCE_ERROR', (d) => seen.push(d));
	socket.serverMessage({
		op: 0,
		t: 'PRESENCE_ERROR',
		s: 3,
		d: {code: 'not_allowed', message: 'bots only', applied: true},
	});
	assert.deepEqual(seen, [{code: 'not_allowed', message: 'bots only', applied: true}]);
	assert.equal(client.state, 'ready');
	client.disconnect();
});

test('rate_limited waits retry_after and sends only the latest presence', async () => {
	const {client, socket} = await connectReady();
	client.updatePresence({status: 'online', activities: [ActivityBuilder.playing('First')]});
	let updates = socket.sent.filter((frame) => frame.op === GatewayOpcodes.PresenceUpdate);
	assert.equal(updates.length, 1);
	assert.deepEqual(updates[0].d.activities, [{type: 0, name: 'First'}]);

	socket.serverMessage({
		op: 0,
		t: 'PRESENCE_ERROR',
		s: 2,
		d: {code: 'rate_limited', message: 'slow down', applied: false, retry_after: 0.05},
	});
	client.updatePresence({status: 'online', activities: [{type: 0, name: 'Intermediate'}]});
	client.updatePresence({status: 'idle', activities: [{type: 2, name: 'Latest'}]});
	updates = socket.sent.filter((frame) => frame.op === GatewayOpcodes.PresenceUpdate);
	assert.equal(updates.length, 1);
	await tick(90);
	updates = socket.sent.filter((frame) => frame.op === GatewayOpcodes.PresenceUpdate);
	assert.equal(updates.length, 2);
	assert.deepEqual(updates[1].d, {status: 'idle', activities: [{type: 2, name: 'Latest'}]});
	client.disconnect();
});
