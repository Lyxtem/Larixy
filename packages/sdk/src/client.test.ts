// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it, vi} from 'vitest';
import {EmbedBuilder, inviteUrl, PermissionFlags, PermissionsBitField} from './builders/index';
import {Client} from './client';
import type {WebSocketLike} from './gateway/socket';
import type {Snowflake} from './types/index';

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

	close(): void {
		this.readyState = 3;
	}

	serverSend(payload: unknown): void {
		for (const listener of [...(this.listeners.get('message') ?? [])]) {
			(listener as (e: unknown) => void)({data: JSON.stringify(payload)});
		}
	}
}

const GUILD_ID = '1572714850054832128' as Snowflake;
const CHANNEL_ID = '1573072001109590016' as Snowflake;
const USER_ID = '1574838168002232320' as Snowflake;
const ROLE_ID = '1575916858895237121' as Snowflake;

const READY = {
	op: 0,
	t: 'READY',
	s: 1,
	d: {
		session_id: 'session-1',
		version: 1,
		user: {id: '1574794172777365504', username: 'Larixy', bot: true},
		guilds: [],
		private_channels: [],
		presences: [],
		relationships: [],
		users: [],
		sessions: [],
		read_states: [],
		user_settings: null,
		user_guild_settings: [],
		notes: {},
		pinned_dms: [],
		favorite_memes: [],
		webauthn_credentials: [],
		rtc_regions: [],
		country_code: 'DO',
	},
};

function guildCreatePayload(channelOverwrites: unknown[]) {
	return {
		op: 0,
		t: 'GUILD_CREATE',
		s: 2,
		d: {
			id: GUILD_ID,
			properties: {id: GUILD_ID, name: 'Larixy', owner_id: '1572628823520837632', member_count: 3},
			roles: [
				{id: GUILD_ID, name: '@everyone', permissions: '3072', color: 0, position: 0, mentionable: false},
				{id: ROLE_ID, name: 'Avisos', permissions: '0', color: 0, position: 1, mentionable: true},
			],
			channels: [
				{
					id: CHANNEL_ID,
					guild_id: GUILD_ID,
					name: 'avisos',
					type: 0,
					permission_overwrites: channelOverwrites,
				},
			],
			emojis: [],
			stickers: [],
			members: [{user: {id: USER_ID, username: 'Solumeak'}, roles: [ROLE_ID], nick: null, joined_at: '2026-11-20T00:00:00.000Z'}],
			member_count: 3,
			online_count: 2,
			presences: [],
			voice_states: [],
			joined_at: '2026-11-20T00:00:00.000Z',
		},
	};
}

function makeClient(fetchImpl?: typeof fetch) {
	const sockets: FakeSocket[] = [];
	const client = new Client({
		token: 'test-token',
		gatewayUrl: 'wss://gateway.test',
		baseUrl: 'https://instance.test/api/v1',
		webSocket: () => {
			const socket = new FakeSocket();
			sockets.push(socket);
			return socket;
		},
		fetch: fetchImpl,
	});
	return {client, sockets};
}

async function loginAndSync(client: Client, sockets: FakeSocket[], overwrites: unknown[]) {
	const login = client.login();
	const socket = sockets[0];
	socket.serverSend({op: 10, d: {heartbeat_interval: 60_000}});
	socket.serverSend(READY);
	await login;
	socket.serverSend(guildCreatePayload(overwrites));
	return socket;
}

describe('Client', () => {
	it('logs in, exposes its user and fills the cache from GUILD_CREATE', async () => {
		const {client, sockets} = makeClient();
		const onReady = vi.fn();
		client.on('ready', onReady);
		await loginAndSync(client, sockets, []);
		expect(onReady).toHaveBeenCalledWith(client);
		expect(client.user?.username).toBe('Larixy');
		const guild = client.guilds[0];
		expect(guild?.name).toBe('Larixy');
		expect(guild?.channels.map((c) => c.name)).toEqual(['avisos']);
		expect(guild?.roles.map((r) => r.name)).toEqual(['@everyone', 'Avisos']);
		expect(client.cache.getMember(GUILD_ID, USER_ID)?.displayName).toBe('Solumeak');
		client.destroy();
	});

	it('computes channel permissions through overwrites', async () => {
		// Role overwrite denies SEND_MESSAGES for the member's role.
		const denied = makeClient();
		await loginAndSync(denied.client, denied.sockets, [{id: ROLE_ID, type: 0, allow: '0', deny: '2048'}]);
		const memberA = denied.client.cache.getMember(GUILD_ID, USER_ID)!;
		const channelA = denied.client.cache.channels.get(CHANNEL_ID)!;
		const permsA = await denied.client.computeChannelPermissions(memberA, channelA);
		expect(permsA.has('VIEW_CHANNEL')).toBe(true);
		expect(permsA.has('SEND_MESSAGES')).toBe(false);
		denied.client.destroy();

		// A member overwrite grants it back.
		const granted = makeClient();
		await loginAndSync(granted.client, granted.sockets, [
			{id: ROLE_ID, type: 0, allow: '0', deny: '2048'},
			{id: USER_ID, type: 1, allow: '2048', deny: '0'},
		]);
		const memberB = granted.client.cache.getMember(GUILD_ID, USER_ID)!;
		const channelB = granted.client.cache.channels.get(CHANNEL_ID)!;
		const permsB = await granted.client.computeChannelPermissions(memberB, channelB);
		expect(permsB.has('SEND_MESSAGES')).toBe(true);
		granted.client.destroy();
	});

	it('wraps MESSAGE_CREATE and replies through REST', async () => {
		const calls: Array<{url: string; body: unknown}> = [];
		const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
			calls.push({url: String(input), body: init?.body ? JSON.parse(String(init.body)) : undefined});
			return new Response(
				JSON.stringify({id: '9001', channel_id: CHANNEL_ID, guild_id: GUILD_ID, content: 'pong', timestamp: '2026-11-29T00:00:00.000Z', author: {id: '1574794172777365504', username: 'Larixy'}}),
				{status: 200, headers: {'content-type': 'application/json'}},
			);
		}) as typeof fetch;
		const {client, sockets} = makeClient(fetchImpl);
		const socket = await loginAndSync(client, sockets, []);
		const onMessage = vi.fn();
		client.on('messageCreate', onMessage);
		socket.serverSend({
			op: 0,
			t: 'MESSAGE_CREATE',
			s: 3,
			d: {
				id: '9000',
				channel_id: CHANNEL_ID,
				guild_id: GUILD_ID,
				content: 'ping',
				timestamp: '2026-11-29T00:00:00.000Z',
				author: {id: USER_ID, username: 'Solumeak'},
			},
		});
		expect(onMessage).toHaveBeenCalledTimes(1);
		const message = onMessage.mock.calls[0][0];
		expect(message.content).toBe('ping');
		expect(message.author?.username).toBe('Solumeak');
		const reply = await message.reply('pong');
		expect(reply.id).toBe('9001');
		expect(calls[0].url).toContain(`/channels/${CHANNEL_ID}/messages`);
		expect((calls[0].body as {message_reference?: {message_id: string}}).message_reference?.message_id).toBe('9000');
		client.destroy();
	});
});

describe('PermissionsBitField', () => {
	it('resolves flags, decimal strings and big flags beyond 2^53', () => {
		const bits = new PermissionsBitField(['VIEW_CHANNEL', 'SEND_MESSAGES']);
		expect(bits.serialize()).toBe('3072');
		expect(new PermissionsBitField('3072').has('VIEW_CHANNEL')).toBe(true);
		const big = new PermissionsBitField(PermissionFlags.VIEW_CHANNEL_MEMBERS);
		expect(big.serialize()).toBe((1n << 54n).toString());
		expect(new PermissionsBitField(big.serialize()).has('VIEW_CHANNEL_MEMBERS')).toBe(true);
	});

	it('treats ADMINISTRATOR as every permission and reports missing flags', () => {
		const admin = new PermissionsBitField(PermissionFlags.ADMINISTRATOR);
		expect(admin.has('BAN_MEMBERS')).toBe(true);
		expect(admin.has('BAN_MEMBERS', false)).toBe(false);
		const plain = new PermissionsBitField('3072');
		expect(plain.missing(['VIEW_CHANNEL', 'BAN_MEMBERS'])).toEqual(['BAN_MEMBERS']);
	});
});

describe('EmbedBuilder and inviteUrl', () => {
	it('builds API-shaped embeds with hex colors', () => {
		const embed = new EmbedBuilder().setTitle('Hola').setColor('#ff0044').addField({name: 'a', value: 'b', inline: true}).toJSON();
		expect(embed.title).toBe('Hola');
		expect(embed.color).toBe(0xff0044);
		expect(embed.fields).toEqual([{name: 'a', value: 'b', inline: true}]);
	});

	it('builds the OAuth2 invite URL with the decimal permission mask', () => {
		const url = inviteUrl({clientId: '1574794172777365504' as Snowflake, permissions: ['VIEW_CHANNEL', 'SEND_MESSAGES']});
		expect(url).toContain('https://larixy.xyz/oauth2/authorize');
		expect(url).toContain('client_id=1574794172777365504');
		expect(url).toContain('scope=bot');
		expect(url).toContain('permissions=3072');
	});
});
