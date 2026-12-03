// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it, vi} from 'vitest';
import {ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder} from '../builders/components';
import {Client} from '../client';
import type {WebSocketLike} from '../gateway/socket';
import type {InteractionCreatePayload} from '../types/gateway';
import type {Snowflake} from '../types/index';
import {Interaction} from './interaction';
import {normalizeSendOptions} from './message';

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
const MESSAGE_ID = '1574000000000000001' as Snowflake;
const USER_ID = '1574838168002232320' as Snowflake;
const INTERACTION_ID = '1574000000000000002' as Snowflake;
const INTERACTION_TOKEN = 'interaction-token-abc';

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

function interactionPayload(values?: string[]): InteractionCreatePayload {
	return {
		id: INTERACTION_ID,
		token: INTERACTION_TOKEN,
		type: 3,
		data: {custom_id: 'pick', component_type: 3, ...(values ? {values} : {})},
		message: {
			id: MESSAGE_ID,
			channel_id: CHANNEL_ID,
			author: {id: '1574794172777365504', username: 'Larixy', bot: true},
			type: 0,
			flags: 0,
			content: '',
			timestamp: '2026-12-02T00:00:00.000Z',
			pinned: false,
			mention_everyone: false,
			tts: false,
			mentions: [],
			mention_roles: [],
			components: [{type: 1, components: [{type: 3, custom_id: 'pick', options: [{label: 'Uno', value: '1'}]}]}],
		},
		channel_id: CHANNEL_ID,
		guild_id: GUILD_ID,
		user: {id: USER_ID, username: 'Solumeak'},
	} as unknown as InteractionCreatePayload;
}

function modalSubmitPayload(): InteractionCreatePayload {
	const base = interactionPayload();
	return {
		...base,
		type: 5,
		data: {
			custom_id: 'survey',
			components: [
				{type: 1, components: [{type: 4, custom_id: 'name', value: 'Solumeak'}]},
				{type: 1, components: [{type: 4, custom_id: 'bio', value: 'Probando modales'}]},
			],
		},
	} as unknown as InteractionCreatePayload;
}

interface RecordedCall {
	url: string;
	method: string;
	headers: Record<string, string>;
	body: unknown;
}

function makeClient() {
	const calls: RecordedCall[] = [];
	const sockets: FakeSocket[] = [];
	const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
		calls.push({
			url: String(input),
			method: init?.method ?? 'GET',
			headers: (init?.headers ?? {}) as Record<string, string>,
			body: init?.body ? JSON.parse(String(init.body)) : undefined,
		});
		if (init?.method === 'POST' && String(input).endsWith('/callback')) {
			return new Response(null, {status: 204});
		}
		return new Response(
			JSON.stringify({
				id: '1574000000000000099',
				channel_id: CHANNEL_ID,
				author: {id: '1574794172777365504', username: 'Larixy', bot: true},
				type: 0,
				flags: 0,
				content: 'respuesta',
				timestamp: '2026-12-02T00:00:00.000Z',
				pinned: false,
				mention_everyone: false,
				tts: false,
				mentions: [],
				mention_roles: [],
			}),
			{status: 200, headers: {'content-type': 'application/json'}},
		);
	}) as typeof fetch;
	const client = new Client({
		token: 'bot-token',
		gatewayUrl: 'wss://gateway.test',
		baseUrl: 'https://instance.test/api/v1',
		webSocket: () => {
			const socket = new FakeSocket();
			sockets.push(socket);
			return socket;
		},
		fetch: fetchImpl,
	});
	return {client, calls, sockets};
}

describe('Interaction helpers', () => {
	it('reply posts callback type 4 with the message payload and no bot auth', async () => {
		const {client, calls} = makeClient();
		const interaction = new Interaction(client, interactionPayload(['1']));
		expect(interaction.customId).toBe('pick');
		expect(interaction.values).toEqual(['1']);
		expect(interaction.isStringSelect()).toBe(true);
		expect(interaction.isButton()).toBe(false);
		expect(interaction.user.username).toBe('Solumeak');
		expect(interaction.message.components).toHaveLength(1);

		await interaction.reply({
			content: 'Elegiste el 1',
			components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ok').setLabel('OK'))],
		});
		expect(calls).toHaveLength(1);
		expect(calls[0].method).toBe('POST');
		expect(calls[0].url).toBe(
			`https://instance.test/api/v1/interactions/${INTERACTION_ID}/${INTERACTION_TOKEN}/callback`,
		);
		expect(calls[0].headers.authorization).toBeUndefined();
		expect(calls[0].body).toEqual({
			type: 4,
			data: {
				content: 'Elegiste el 1',
				components: [{type: 1, components: [{type: 2, style: 1, custom_id: 'ok', label: 'OK'}]}],
			},
		});
		client.destroy();
	});

	it('reply with ephemeral sets the EPHEMERAL flag (1 << 6)', async () => {
		const {client, calls} = makeClient();
		const interaction = new Interaction(client, interactionPayload());
		await interaction.reply({content: 'Solo tú ves esto', ephemeral: true});
		expect(calls[0].body).toEqual({type: 4, data: {content: 'Solo tú ves esto', flags: 64}});
		client.destroy();
	});

	it('deferReply and deferUpdate post bare callbacks of types 5 and 6', async () => {
		const {client, calls} = makeClient();
		const interaction = new Interaction(client, interactionPayload());
		await interaction.deferReply();
		await interaction.deferUpdate();
		expect(calls[0].body).toEqual({type: 5});
		expect(calls[1].body).toEqual({type: 6});
		client.destroy();
	});

	it('update posts callback type 7 against the original message', async () => {
		const {client, calls} = makeClient();
		const interaction = new Interaction(client, interactionPayload());
		await interaction.update('Actualizado');
		expect(calls[0].body).toEqual({type: 7, data: {content: 'Actualizado'}});
		client.destroy();
	});

	it('showModal posts callback type 9 with the modal data and no bot auth', async () => {
		const {client, calls} = makeClient();
		const interaction = new Interaction(client, interactionPayload());
		await interaction.showModal(
			new ModalBuilder()
				.setCustomId('survey')
				.setTitle('Encuesta')
				.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('name').setLabel('Nombre'))),
		);
		expect(calls).toHaveLength(1);
		expect(calls[0].method).toBe('POST');
		expect(calls[0].url).toBe(
			`https://instance.test/api/v1/interactions/${INTERACTION_ID}/${INTERACTION_TOKEN}/callback`,
		);
		expect(calls[0].headers.authorization).toBeUndefined();
		expect(calls[0].body).toEqual({
			type: 9,
			data: {
				custom_id: 'survey',
				title: 'Encuesta',
				components: [{type: 1, components: [{type: 4, custom_id: 'name', style: 1, label: 'Nombre'}]}],
			},
		});
		client.destroy();
	});

	it('showModal also accepts plain modal data', async () => {
		const {client, calls} = makeClient();
		const interaction = new Interaction(client, interactionPayload());
		await interaction.showModal({
			custom_id: 'plain',
			title: 'Plano',
			components: [{type: 1, components: [{type: 4, custom_id: 'x', style: 1, label: 'X'}]}],
		});
		expect(calls[0].body).toEqual({
			type: 9,
			data: {
				custom_id: 'plain',
				title: 'Plano',
				components: [{type: 1, components: [{type: 4, custom_id: 'x', style: 1, label: 'X'}]}],
			},
		});
		client.destroy();
	});

	it('editReply patches @original and followUp posts a followup, both returning the message', async () => {
		const {client, calls} = makeClient();
		const interaction = new Interaction(client, interactionPayload());
		const edited = await interaction.editReply('Respuesta final');
		expect(calls[0].method).toBe('PATCH');
		expect(calls[0].url).toBe(
			`https://instance.test/api/v1/interactions/${INTERACTION_ID}/${INTERACTION_TOKEN}/messages/@original`,
		);
		expect(calls[0].headers.authorization).toBeUndefined();
		expect(calls[0].body).toEqual({content: 'Respuesta final'});
		expect(edited.content).toBe('respuesta');

		const follow = await interaction.followUp({content: 'Otro mensaje', ephemeral: true});
		expect(calls[1].method).toBe('POST');
		expect(calls[1].url).toBe(
			`https://instance.test/api/v1/interactions/${INTERACTION_ID}/${INTERACTION_TOKEN}/followups`,
		);
		expect(calls[1].body).toEqual({content: 'Otro mensaje', flags: 64});
		expect(follow.id).toBe('1574000000000000099');
		client.destroy();
	});
});

describe('modal submit interactions (type 5)', () => {
	it('exposes isModalSubmit, fields and getTextInputValue from the submit payload', () => {
		const {client} = makeClient();
		const interaction = new Interaction(client, modalSubmitPayload());
		expect(interaction.isModalSubmit()).toBe(true);
		expect(interaction.customId).toBe('survey');
		expect(interaction.fields).toEqual(
			new Map([
				['name', 'Solumeak'],
				['bio', 'Probando modales'],
			]),
		);
		expect(interaction.getTextInputValue('name')).toBe('Solumeak');
		expect(interaction.getTextInputValue('bio')).toBe('Probando modales');
		expect(interaction.getTextInputValue('missing')).toBeUndefined();
		client.destroy();
	});

	it('keeps the component accessors safe on a modal submit: no component_type, no values', () => {
		const {client} = makeClient();
		const interaction = new Interaction(client, modalSubmitPayload());
		expect(interaction.componentType).toBeUndefined();
		expect(interaction.values).toEqual([]);
		expect(interaction.isButton()).toBe(false);
		expect(interaction.isStringSelect()).toBe(false);
		client.destroy();
	});

	it('keeps type 3 component interactions intact: component_type, values, empty fields', () => {
		const {client} = makeClient();
		const interaction = new Interaction(client, interactionPayload(['1', '2']));
		expect(interaction.isModalSubmit()).toBe(false);
		expect(interaction.componentType).toBe(3);
		expect(interaction.values).toEqual(['1', '2']);
		expect(interaction.fields.size).toBe(0);
		expect(interaction.getTextInputValue('name')).toBeUndefined();
		client.destroy();
	});
});

describe('INTERACTION_CREATE dispatch', () => {
	it('the client wraps the payload in an Interaction and emits interactionCreate', async () => {
		const {client, sockets} = makeClient();
		const onInteraction = vi.fn();
		client.on('interactionCreate', onInteraction);
		const login = client.login();
		const socket = sockets[0];
		socket.serverSend({op: 10, d: {heartbeat_interval: 60_000}});
		socket.serverSend(READY);
		await login;
		socket.serverSend({op: 0, t: 'INTERACTION_CREATE', s: 2, d: interactionPayload(['1', '2'])});
		expect(onInteraction).toHaveBeenCalledTimes(1);
		const interaction = onInteraction.mock.calls[0][0] as Interaction;
		expect(interaction).toBeInstanceOf(Interaction);
		expect(interaction.customId).toBe('pick');
		expect(interaction.values).toEqual(['1', '2']);
		expect(interaction.guildId).toBe(GUILD_ID);
		expect(interaction.channelId).toBe(CHANNEL_ID);
		expect(interaction.messageId).toBe(MESSAGE_ID);
		client.destroy();
	});
});

describe('message sends with components', () => {
	it('normalizeSendOptions converts component builders to API JSON', () => {
		const body = normalizeSendOptions({
			content: 'Vota',
			components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('vote').setLabel('Votar'))],
		});
		expect(body).toEqual({
			content: 'Vota',
			embeds: undefined,
			components: [{type: 1, components: [{type: 2, style: 1, custom_id: 'vote', label: 'Votar'}]}],
		});
	});

	it('rest.messages.send passes components through to the API', async () => {
		const {client, calls} = makeClient();
		await client.rest.messages.send(CHANNEL_ID, {
			content: 'Vota',
			components: [{type: 1, components: [{type: 2, style: 1, custom_id: 'vote', label: 'Votar'}]}],
		});
		expect(calls[0].url).toBe(`https://instance.test/api/v1/channels/${CHANNEL_ID}/messages`);
		expect(calls[0].headers.authorization).toBe('Bot bot-token');
		expect(calls[0].body).toEqual({
			content: 'Vota',
			components: [{type: 1, components: [{type: 2, style: 1, custom_id: 'vote', label: 'Votar'}]}],
		});
		client.destroy();
	});
});
