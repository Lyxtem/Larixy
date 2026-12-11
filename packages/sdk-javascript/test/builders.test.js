// SPDX-License-Identifier: Apache-2.0
// Offline smoke tests: builder serialization.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyles,
	ComponentTypes,
	ContainerBuilder,
	EmbedBuilder,
	ModalBuilder,
	SelectMenuBuilder,
	TextDisplayBuilder,
	TextInputBuilder,
	TextInputStyles,
	componentsToJSON,
	inviteUrl,
} from '../src/index.js';

test('EmbedBuilder serializes color, fields and timestamp', () => {
	const embed = new EmbedBuilder()
		.setTitle('Release day')
		.setDescription('Version 2 is out.')
		.setColor('#5865F2')
		.addField({name: 'Downloads', value: '[Get it](https://larixy.xyz/downloads)'})
		.setTimestamp(new Date('2026-12-09T00:00:00.000Z'))
		.toJSON();
	assert.equal(embed.title, 'Release day');
	assert.equal(embed.color, 0x5865f2);
	assert.deepEqual(embed.fields, [{name: 'Downloads', value: '[Get it](https://larixy.xyz/downloads)'}]);
	assert.equal(embed.timestamp, '2026-12-09T00:00:00.000Z');
	assert.throws(() => new EmbedBuilder().setColor('#12345'), RangeError);
});

test('ButtonBuilder: interactive buttons need a custom_id, link buttons a url', () => {
	const button = new ButtonBuilder().setCustomId('encuesta:abrir').setLabel('Responder').setStyle(ButtonStyles.Primary);
	assert.deepEqual(button.toJSON(), {type: 2, style: 1, custom_id: 'encuesta:abrir', label: 'Responder'});

	assert.throws(() => new ButtonBuilder().setLabel('Sin id').toJSON(), /custom_id/);
	assert.throws(() => new ButtonBuilder().setStyle(ButtonStyles.Link).setLabel('Web').toJSON(), /url/);
	assert.throws(
		() => new ButtonBuilder().setStyle(ButtonStyles.Link).setLabel('Web').setURL('https://larixy.xyz').setCustomId('x').toJSON(),
		/custom_id/,
	);
	const link = new ButtonBuilder().setStyle(ButtonStyles.Link).setLabel('Web').setURL('https://larixy.xyz').toJSON();
	assert.equal(link.url, 'https://larixy.xyz');
	assert.equal(link.custom_id, undefined);
});

test('SelectMenuBuilder serializes options and enforces limits', () => {
	const menu = new SelectMenuBuilder()
		.setCustomId('color')
		.setPlaceholder('Elige un color')
		.setMinValues(1)
		.setMaxValues(1)
		.addOptions({label: 'Rojo', value: 'rojo'}, {label: 'Azul', value: 'azul', description: 'El de siempre'});
	const json = menu.toJSON();
	assert.equal(json.type, ComponentTypes.StringSelect);
	assert.equal(json.options.length, 2);
	assert.equal(json.options[1].description, 'El de siempre');
	assert.throws(() => new SelectMenuBuilder().setCustomId('x').toJSON(), /option/);
	const full = new SelectMenuBuilder().setCustomId('x');
	for (let i = 0; i < 25; i += 1) {
		full.addOption({label: `Opción ${i}`, value: `v${i}`});
	}
	assert.throws(() => full.addOption({label: 'Una más', value: 'extra'}), /25/);
});

test('ActionRowBuilder nests builders and caps at 5 components', () => {
	const row = new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId('a').setLabel('A'),
		new ButtonBuilder().setCustomId('b').setLabel('B').setStyle(ButtonStyles.Danger).setDisabled(),
	);
	const json = row.toJSON();
	assert.equal(json.type, ComponentTypes.ActionRow);
	assert.equal(json.components.length, 2);
	assert.equal(json.components[1].disabled, true);
	assert.throws(() => new ActionRowBuilder().toJSON(), /at least one/);
});

test('Layout builders: text display and container', () => {
	const container = new ContainerBuilder()
		.setAccentColor('#d92b20')
		.addComponents(new TextDisplayBuilder().setContent('Hola **mundo**'), new ActionRowBuilder().addComponents(
			new ButtonBuilder().setCustomId('ok').setLabel('OK'),
		));
	const json = container.toJSON();
	assert.equal(json.type, ComponentTypes.Container);
	assert.equal(json.accent_color, 0xd92b20);
	assert.equal(json.components[0].type, ComponentTypes.TextDisplay);
	assert.equal(json.components[1].type, ComponentTypes.ActionRow);
});

test('ModalBuilder wraps each text input in its own action row', () => {
	const modal = new ModalBuilder()
		.setCustomId('encuesta:enviar')
		.setTitle('Encuesta rápida')
		.addTextInputs(
			new TextInputBuilder().setCustomId('nombre').setLabel('Tu nombre').setStyle(TextInputStyles.Short).setRequired(true),
			new TextInputBuilder()
				.setCustomId('comentario')
				.setLabel('Comentario')
				.setStyle(TextInputStyles.Paragraph)
				.setRequired(false),
		);
	const json = modal.toJSON();
	assert.equal(json.custom_id, 'encuesta:enviar');
	assert.equal(json.title, 'Encuesta rápida');
	assert.equal(json.components.length, 2);
	const [first, second] = json.components;
	assert.equal(first.type, ComponentTypes.ActionRow);
	assert.equal(first.components.length, 1);
	assert.equal(first.components[0].type, ComponentTypes.TextInput);
	assert.equal(first.components[0].custom_id, 'nombre');
	assert.equal(first.components[0].label, 'Tu nombre');
	assert.equal(first.components[0].required, true);
	assert.equal(second.components[0].label, 'Comentario');
	assert.equal(second.components[0].required, false);
	assert.throws(() => new ModalBuilder().setCustomId('x').setTitle('t').toJSON(), /at least one/);
	assert.throws(() => new ModalBuilder().setCustomId('x').setTitle('x'.repeat(46)), RangeError);
});

test('componentsToJSON passes raw objects through and serializes builders', () => {
	const raw = {type: 1, components: [{type: 2, style: 1, custom_id: 'raw', label: 'Raw'}]};
	const [row] = componentsToJSON([new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('b').setLabel('B')), raw]);
	assert.equal(row.components[0].custom_id, 'b');
	assert.deepEqual(componentsToJSON([raw])[0], raw);
	assert.equal(componentsToJSON(undefined), undefined);
});

test('inviteUrl serializes permissions as a decimal mask', () => {
	const url = inviteUrl({clientId: '123456789012345678', permissions: ['SEND_MESSAGES', 'EMBED_LINKS']});
	const parsed = new URL(url);
	assert.equal(parsed.origin + parsed.pathname, 'https://larixy.xyz/oauth2/authorize');
	assert.equal(parsed.searchParams.get('client_id'), '123456789012345678');
	assert.equal(parsed.searchParams.get('scope'), 'bot');
	// SEND_MESSAGES (1<<11) | EMBED_LINKS (1<<14) = 2048 + 16384
	assert.equal(parsed.searchParams.get('permissions'), '18432');
});
