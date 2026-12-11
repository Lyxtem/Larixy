// SPDX-License-Identifier: Apache-2.0
// Offline smoke tests: gateway payload handling with a fake socket.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {GatewayClient, withGatewayQuery} from '../src/gateway/index.js';
import {GatewayOpcodes} from '../src/types/index.js';

/** A minimal WebSocket double: records sent frames, lets the test play the server. */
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

	// --- test-side server controls ---

	serverMessage(payload) {
		this.#fire('message', {data: JSON.stringify(payload)});
	}

	serverRaw(text) {
		this.#fire('message', {data: text});
	}

	serverClose(code, reason = '') {
		this.readyState = 3;
		this.#fire('close', {code, reason});
	}

	#fire(type, event) {
		for (const listener of [...(this.listeners.get(type) ?? [])]) {
			listener(event);
		}
	}
}

const factory = (url) => new FakeWebSocket(url);
const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

function makeClient(extra = {}) {
	FakeWebSocket.instances = [];
	return new GatewayClient({
		token: 'test-token',
		url: 'wss://gateway.test/socket',
		webSocket: factory,
		reconnect: {baseDelayMs: 5, maxDelayMs: 20},
		...extra,
	});
}

async function connectReady(client, {seq = 1} = {}) {
	const promise = client.connect();
	await tick();
	const socket = FakeWebSocket.instances.at(-1);
	socket.serverMessage({op: GatewayOpcodes.Hello, d: {heartbeat_interval: 60_000}});
	socket.serverMessage({
		op: GatewayOpcodes.Dispatch,
		t: 'READY',
		s: seq,
		d: {session_id: 'session-1', user: {id: '100000000000000001', username: 'testbot'}, guilds: []},
	});
	await promise;
	return socket;
}

test('withGatewayQuery appends v and encoding, keeps existing params', () => {
	const url = new URL(withGatewayQuery('wss://gateway.test/socket'));
	assert.equal(url.searchParams.get('v'), '1');
	assert.equal(url.searchParams.get('encoding'), 'json');
	const kept = new URL(withGatewayQuery('wss://gateway.test/socket?v=9'));
	assert.equal(kept.searchParams.get('v'), '9');
});

test('hello triggers identify with the raw token and ignored events', async () => {
	const client = makeClient({ignoredEvents: ['TYPING_START']});
	const promise = client.connect();
	await tick();
	const socket = FakeWebSocket.instances.at(-1);
	assert.match(socket.url, /v=1/);
	socket.serverMessage({op: GatewayOpcodes.Hello, d: {heartbeat_interval: 60_000}});
	const identify = socket.sent.find((frame) => frame.op === GatewayOpcodes.Identify);
	assert.ok(identify, 'identify frame sent');
	assert.equal(identify.d.token, 'test-token');
	assert.deepEqual(identify.d.ignored_events, ['TYPING_START']);
	socket.serverMessage({
		op: GatewayOpcodes.Dispatch,
		t: 'READY',
		s: 1,
		d: {session_id: 's1', user: {id: '1', username: 'bot'}, guilds: []},
	});
	await promise;
	assert.equal(client.state, 'ready');
	assert.equal(client.sessionId, 's1');
	client.disconnect();
});

test('dispatches are emitted by name and the sequence is tracked', async () => {
	const client = makeClient();
	const socket = await connectReady(client);
	const seen = [];
	client.on('MESSAGE_CREATE', (d) => seen.push(d));
	client.on('INTERACTION_CREATE', (d) => seen.push(d));
	socket.serverMessage({op: 0, t: 'MESSAGE_CREATE', s: 7, d: {id: 'm1', content: 'hola'}});
	socket.serverMessage({op: 0, t: 'INTERACTION_CREATE', s: 8, d: {id: 'i1', type: 3, token: 'tok'}});
	assert.equal(client.lastSeq, 8);
	assert.deepEqual(seen.map((d) => d.id), ['m1', 'i1']);
	client.disconnect();
});

test('heartbeats carry the last sequence and ACKs reset the zombie check', async () => {
	const client = makeClient();
	const promise = client.connect();
	await tick();
	const socket = FakeWebSocket.instances.at(-1);
	socket.serverMessage({op: GatewayOpcodes.Hello, d: {heartbeat_interval: 25}});
	socket.serverMessage({op: 0, t: 'READY', s: 3, d: {session_id: 's1', user: {id: '1', username: 'bot'}, guilds: []}});
	await promise;
	await tick(40);
	const heartbeats = socket.sent.filter((frame) => frame.op === GatewayOpcodes.Heartbeat);
	assert.ok(heartbeats.length >= 1, 'at least one heartbeat sent');
	assert.equal(heartbeats[0].d, 3);
	socket.serverMessage({op: GatewayOpcodes.HeartbeatAck});
	client.disconnect();
});

test('a dropped connection resumes with session id and sequence', async () => {
	const client = makeClient();
	const first = await connectReady(client, {seq: 5});
	const events = [];
	client.on('reconnecting', (info) => events.push(info));
	first.serverClose(1006, 'connection reset');
	await tick(60);
	assert.equal(events.length, 1);
	assert.equal(events[0].attempt, 1);
	const second = FakeWebSocket.instances.at(-1);
	assert.notEqual(second, first);
	second.serverMessage({op: GatewayOpcodes.Hello, d: {heartbeat_interval: 60_000}});
	const resume = second.sent.find((frame) => frame.op === GatewayOpcodes.Resume);
	assert.ok(resume, 'resume frame sent');
	assert.equal(resume.d.session_id, 'session-1');
	assert.equal(resume.d.seq, 5);
	second.serverMessage({op: 0, t: 'RESUMED', s: 6, d: {}});
	assert.equal(client.state, 'ready');
	client.disconnect();
});

test('authentication failure (4004) is fatal: no reconnect', async () => {
	const client = makeClient();
	const socket = await connectReady(client);
	const disconnected = [];
	client.on('disconnected', (info) => disconnected.push(info));
	socket.serverClose(4004, 'Authentication failed');
	await tick(60);
	assert.deepEqual(disconnected, [{code: 4004, reason: 'Authentication failed', fatal: true}]);
	assert.equal(client.state, 'closed');
	assert.equal(FakeWebSocket.instances.length, 1, 'no new socket was opened');
	client.disconnect();
});

test('session timeout (4009) drops the session and re-identifies', async () => {
	const client = makeClient();
	const first = await connectReady(client);
	first.serverClose(4009, 'Session timed out');
	await tick(60);
	assert.equal(client.sessionId, null);
	const second = FakeWebSocket.instances.at(-1);
	assert.notEqual(second, first);
	second.serverMessage({op: GatewayOpcodes.Hello, d: {heartbeat_interval: 60_000}});
	assert.ok(second.sent.some((frame) => frame.op === GatewayOpcodes.Identify), 'fresh identify sent');
	assert.ok(!second.sent.some((frame) => frame.op === GatewayOpcodes.Resume), 'no resume attempted');
	client.disconnect();
});

test('a non-JSON frame surfaces an error event instead of crashing', async () => {
	const client = makeClient();
	const socket = await connectReady(client);
	const errors = [];
	client.on('error', (error) => errors.push(error));
	socket.serverRaw('this is not json{');
	assert.equal(errors.length, 1);
	assert.match(errors[0].message, /non-JSON/);
	client.disconnect();
});
