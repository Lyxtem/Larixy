// SPDX-License-Identifier: Apache-2.0
// Offline smoke tests: interactions end to end (fake gateway + stub fetch).
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {Client} from '../src/index.js';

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

	close() {
		this.readyState = 3;
	}

	serverMessage(payload) {
		for (const listener of [...(this.listeners.get('message') ?? [])]) {
			listener({data: JSON.stringify(payload)});
		}
	}
}

const tick = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));

/** A fetch stub that records calls and answers 204 (like the callback endpoint). */
function makeFetchStub(calls) {
	return async (url, init = {}) => {
		calls.push({url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined});
		return new Response(null, {status: 204});
	};
}

async function makeReadyClient(calls) {
	FakeWebSocket.instances = [];
	const client = new Client({
		token: 'bot-token',
		baseUrl: 'https://api.test/api/v1',
		gatewayUrl: 'wss://gateway.test/socket',
		webSocket: (url) => new FakeWebSocket(url),
		fetch: makeFetchStub(calls),
	});
	const login = client.login();
	await tick();
	const socket = FakeWebSocket.instances.at(-1);
	socket.serverMessage({op: 10, d: {heartbeat_interval: 60_000}});
	socket.serverMessage({
		op: 0,
		t: 'READY',
		s: 1,
		d: {session_id: 'sess', user: {id: '100000000000000001', username: 'testbot'}, guilds: []},
	});
	await login;
	return {client, socket};
}

const BUTTON_INTERACTION = {
	id: '200000000000000001',
	application_id: '100000000000000001',
	type: 3,
	data: {custom_id: 'encuesta:abrir', component_type: 2},
	guild_id: '300000000000000001',
	channel_id: '400000000000000001',
	member: {user: {id: '500000000000000001', username: 'lyxtem'}, roles: []},
	token: 'interaction-token',
	message: {id: '600000000000000001', channel_id: '400000000000000001', content: '¿Tienes un minuto?', components: []},
};

test('button interaction: reply() posts a type 4 callback without bot auth', async () => {
	const calls = [];
	const {client, socket} = await makeReadyClient(calls);
	const seen = new Promise((resolve) => client.once('interactionCreate', resolve));
	socket.serverMessage({op: 0, t: 'INTERACTION_CREATE', s: 2, d: BUTTON_INTERACTION});
	const interaction = await seen;

	assert.equal(interaction.isButton(), true);
	assert.equal(interaction.customId, 'encuesta:abrir');
	assert.equal(interaction.user.username, 'lyxtem');
	assert.equal(interaction.message.id, '600000000000000001');

	await interaction.reply({content: '¡Gracias!', ephemeral: true});
	const call = calls.find((c) => c.url.includes('/interactions/'));
	assert.ok(call, 'callback request made');
	assert.equal(call.method, 'POST');
	assert.equal(call.url, 'https://api.test/api/v1/interactions/200000000000000001/interaction-token/callback');
	assert.equal(call.headers.authorization, undefined, 'the interaction token is the credential');
	assert.deepEqual(call.body, {type: 4, data: {content: '¡Gracias!', flags: 64}});
	assert.equal(interaction.responded, true);
	await assert.rejects(() => interaction.reply('otra vez'), /already been responded/);
	client.destroy();
});

test('deferReply + editReply flow', async () => {
	const calls = [];
	const {client, socket} = await makeReadyClient(calls);
	const seen = new Promise((resolve) => client.once('interactionCreate', resolve));
	socket.serverMessage({op: 0, t: 'INTERACTION_CREATE', s: 2, d: BUTTON_INTERACTION});
	const interaction = await seen;

	await interaction.deferReply();
	const defer = calls.find((c) => c.url.includes('/callback'));
	// A deferred response carries no payload, so it can't be ephemeral.
	assert.deepEqual(defer.body, {type: 5});
	assert.equal(interaction.deferred, true);

	await interaction.editReply('Respuesta final');
	const edit = calls.find((c) => c.method === 'PATCH');
	assert.ok(edit.url.endsWith('/messages/@original'));
	assert.deepEqual(edit.body, {content: 'Respuesta final'});
	client.destroy();
});

test('showModal posts a type 9 callback with row-wrapped inputs', async () => {
	const calls = [];
	const {client, socket} = await makeReadyClient(calls);
	const {ModalBuilder, TextInputBuilder} = await import('../src/index.js');
	const seen = new Promise((resolve) => client.once('interactionCreate', resolve));
	socket.serverMessage({op: 0, t: 'INTERACTION_CREATE', s: 2, d: BUTTON_INTERACTION});
	const interaction = await seen;

	const modal = new ModalBuilder()
		.setCustomId('encuesta:enviar')
		.setTitle('Encuesta rápida')
		.addTextInput(new TextInputBuilder().setCustomId('nombre').setLabel('Tu nombre').setRequired(true));
	await interaction.showModal(modal);

	const call = calls.find((c) => c.url.includes('/callback'));
	assert.equal(call.body.type, 9);
	assert.equal(call.body.data.custom_id, 'encuesta:enviar');
	assert.equal(call.body.data.components[0].type, 1);
	assert.equal(call.body.data.components[0].components[0].custom_id, 'nombre');
	assert.equal(call.body.data.components[0].components[0].label, 'Tu nombre');
	client.destroy();
});

test('modal submit: values are read by custom_id and answered ephemerally', async () => {
	const calls = [];
	const {client, socket} = await makeReadyClient(calls);
	const seen = new Promise((resolve) => client.once('modalSubmit', resolve));
	socket.serverMessage({
		op: 0,
		t: 'INTERACTION_CREATE',
		s: 2,
		d: {
			id: '200000000000000002',
			application_id: '100000000000000001',
			type: 5,
			data: {
				custom_id: 'encuesta:enviar',
				components: [
					{type: 1, components: [{type: 4, custom_id: 'nombre', value: 'Lyxtem'}]},
					{type: 1, components: [{type: 4, custom_id: 'comentario', value: ''}]},
				],
			},
			guild_id: '300000000000000001',
			channel_id: '400000000000000001',
			member: {user: {id: '500000000000000001', username: 'lyxtem'}, roles: []},
			token: 'submit-token',
		},
	});
	const interaction = await seen;

	assert.equal(interaction.isModalSubmit(), true);
	assert.equal(interaction.getTextInputValue('nombre'), 'Lyxtem');
	// An optional field left empty still arrives, with an empty value.
	assert.equal(interaction.getTextInputValue('comentario'), '');
	assert.deepEqual(interaction.textValues, {nombre: 'Lyxtem', comentario: ''});
	await assert.rejects(
		() => interaction.showModal({custom_id: 'x', title: 'X', components: []}),
		/cannot be answered with another modal/,
	);

	await interaction.reply({content: 'Recibido', ephemeral: true});
	const call = calls.find((c) => c.url.includes('/callback'));
	assert.deepEqual(call.body, {type: 4, data: {content: 'Recibido', flags: 64}});
	client.destroy();
});
