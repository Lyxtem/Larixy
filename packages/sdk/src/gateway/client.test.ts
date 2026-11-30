// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it, vi} from 'vitest';
import {GatewayOpcodes} from '../types/gateway';
import {GatewayClient} from './client';
import type {WebSocketLike} from './socket';

type Listener = (event: never) => void;

class FakeSocket implements WebSocketLike {
	readyState = 1;
	sent: Array<{op: number; d?: unknown}> = [];
	private listeners = new Map<string, Set<Listener>>();

	addEventListener(type: string, listener: Listener): void {
		let set = this.listeners.get(type);
		if (!set) {
			set = new Set();
			this.listeners.set(type, set);
		}
		set.add(listener);
	}

	removeEventListener(type: string, listener: Listener): void {
		this.listeners.get(type)?.delete(listener);
	}

	send(data: string): void {
		this.sent.push(JSON.parse(data) as {op: number; d?: unknown});
	}

	close(code?: number, reason?: string): void {
		this.readyState = 3;
		this.fire('close', {code: code ?? 1005, reason: reason ?? ''});
	}

	// --- server side of the fake ---

	serverSend(payload: unknown): void {
		this.fire('message', {data: JSON.stringify(payload)});
	}

	serverClose(code: number, reason = ''): void {
		this.readyState = 3;
		this.fire('close', {code, reason});
	}

	private fire(type: string, event: unknown): void {
		for (const listener of [...(this.listeners.get(type) ?? [])]) {
			(listener as (e: unknown) => void)(event);
		}
	}
}

function makeClient() {
	const sockets: FakeSocket[] = [];
	const client = new GatewayClient({
		token: 'test-token',
		url: 'wss://gateway.test',
		webSocket: () => {
			const socket = new FakeSocket();
			sockets.push(socket);
			return socket;
		},
		reconnect: {baseDelayMs: 5, maxDelayMs: 10},
	});
	return {client, sockets};
}

const HELLO = {op: GatewayOpcodes.HELLO, d: {heartbeat_interval: 30}};
const READY = {
	op: GatewayOpcodes.DISPATCH,
	t: 'READY',
	s: 1,
	d: {session_id: 'session-1', version: 1, user: {id: '1574794172777365504', username: 'Larixy'}, guilds: []},
};

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('GatewayClient', () => {
	it('identifies on HELLO and resolves connect() on READY', async () => {
		const {client, sockets} = makeClient();
		const connected = client.connect();
		const socket = sockets[0];
		socket.serverSend(HELLO);
		const identify = socket.sent.find((p) => p.op === GatewayOpcodes.IDENTIFY);
		expect(identify).toBeDefined();
		expect((identify?.d as {token: string}).token).toBe('test-token');
		socket.serverSend(READY);
		await connected;
		expect(client.state).toBe('ready');
		expect(client.sessionId).toBe('session-1');
		expect(client.user?.username).toBe('Larixy');
		client.disconnect();
	});

	it('heartbeats with the last sequence and routes dispatches', async () => {
		const {client, sockets} = makeClient();
		const connected = client.connect();
		const socket = sockets[0];
		socket.serverSend(HELLO);
		socket.serverSend(READY);
		await connected;

		const onMessage = vi.fn();
		client.on('MESSAGE_CREATE', onMessage);
		socket.serverSend({op: GatewayOpcodes.DISPATCH, t: 'MESSAGE_CREATE', s: 2, d: {id: 'm1', channel_id: 'c1', content: 'hi'}});
		expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({id: 'm1'}));
		expect(client.lastSeq).toBe(2);

		await sleep(45);
		const heartbeat = socket.sent.find((p) => p.op === GatewayOpcodes.HEARTBEAT);
		expect(heartbeat?.d).toBe(2);
		socket.serverSend({op: GatewayOpcodes.HEARTBEAT_ACK});
		client.disconnect();
	});

	it('resumes with session id and sequence after an abnormal drop', async () => {
		const {client, sockets} = makeClient();
		const connected = client.connect();
		const first = sockets[0];
		first.serverSend(HELLO);
		first.serverSend(READY);
		await connected;
		first.serverSend({op: GatewayOpcodes.DISPATCH, t: 'MESSAGE_CREATE', s: 7, d: {id: 'm9'}});

		first.serverClose(1006);
		await sleep(30);
		expect(sockets.length).toBe(2);
		const second = sockets[1];
		second.serverSend(HELLO);
		const resume = second.sent.find((p) => p.op === GatewayOpcodes.RESUME);
		expect(resume).toBeDefined();
		expect((resume?.d as {session_id: string; seq: number}).session_id).toBe('session-1');
		expect((resume?.d as {session_id: string; seq: number}).seq).toBe(7);
		expect(second.sent.some((p) => p.op === GatewayOpcodes.IDENTIFY)).toBe(false);
		second.serverSend({op: GatewayOpcodes.DISPATCH, t: 'RESUMED', s: 8, d: {}});
		expect(client.state).toBe('ready');
		client.disconnect();
	});

	it('re-identifies from scratch when the session is invalidated', async () => {
		const {client, sockets} = makeClient();
		const connected = client.connect();
		const first = sockets[0];
		first.serverSend(HELLO);
		first.serverSend(READY);
		await connected;

		first.serverSend({op: GatewayOpcodes.INVALID_SESSION, d: false});
		await sleep(30);
		expect(client.sessionId).toBeNull();
		const second = sockets[sockets.length - 1];
		second.serverSend(HELLO);
		expect(second.sent.some((p) => p.op === GatewayOpcodes.IDENTIFY)).toBe(true);
		expect(second.sent.some((p) => p.op === GatewayOpcodes.RESUME)).toBe(false);
		client.disconnect();
	});

	it('treats an authentication failure as fatal and stops reconnecting', async () => {
		const {client, sockets} = makeClient();
		const disconnected = vi.fn();
		client.on('disconnected', disconnected);
		const connected = client.connect();
		const expectation = expect(connected).rejects.toMatchObject({code: 4004, fatal: true});
		const socket = sockets[0];
		socket.serverSend(HELLO);
		socket.serverClose(4004, 'Authentication failed');
		await expectation;
		await sleep(30);
		expect(sockets.length).toBe(1);
		expect(client.state).toBe('closed');
		expect(disconnected).toHaveBeenCalledWith({code: 4004, reason: 'Authentication failed', fatal: true});
	});

	it('appends the API version and encoding to the gateway URL', async () => {
		const urls: string[] = [];
		const localSockets: FakeSocket[] = [];
		const local = new GatewayClient({
			token: 'test-token',
			url: 'wss://gateway.test',
			webSocket: (url) => {
				urls.push(url);
				const socket = new FakeSocket();
				localSockets.push(socket);
				return socket;
			},
			reconnect: {baseDelayMs: 5, maxDelayMs: 10},
		});
		const connected = local.connect();
		await sleep(0);
		expect(urls).toEqual(['wss://gateway.test/?v=1&encoding=json']);
		localSockets[0].serverSend(HELLO);
		localSockets[0].serverSend(READY);
		await connected;
		local.disconnect();
	});
});
