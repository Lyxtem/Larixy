// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from 'vitest';
import {ButtonStyles, ComponentTypes, SeparatorSpacing} from '../types/components';
import {
	ActionRowBuilder,
	ButtonBuilder,
	ContainerBuilder,
	componentToJSON,
	SeparatorBuilder,
	StringSelectMenuBuilder,
	StringSelectMenuOptionBuilder,
	TextDisplayBuilder,
} from './components';

describe('ButtonBuilder', () => {
	it('builds the exact button JSON the component schema expects', () => {
		const button = new ButtonBuilder()
			.setStyle(ButtonStyles.SUCCESS)
			.setCustomId('accept')
			.setLabel('Aceptar')
			.toJSON();
		expect(button).toEqual({type: 2, style: 3, custom_id: 'accept', label: 'Aceptar'});
	});

	it('defaults to a primary button and supports emoji-only buttons', () => {
		const button = new ButtonBuilder().setCustomId('wave').setEmoji({name: '👋'}).toJSON();
		expect(button).toEqual({type: 2, style: 1, custom_id: 'wave', emoji: {name: '👋'}});
	});

	it('builds link buttons with a url and no custom_id', () => {
		const button = new ButtonBuilder()
			.setStyle(ButtonStyles.LINK)
			.setLabel('Ver directo')
			.setURL('https://larixy.xyz')
			.toJSON();
		expect(button).toEqual({type: 2, style: 5, label: 'Ver directo', url: 'https://larixy.xyz'});
	});

	it('rejects a link button without url and a non-link button without custom_id', () => {
		expect(() => new ButtonBuilder().setStyle(ButtonStyles.LINK).setLabel('x').toJSON()).toThrow(RangeError);
		expect(() => new ButtonBuilder().setLabel('x').toJSON()).toThrow(RangeError);
		expect(() =>
			new ButtonBuilder()
				.setStyle(ButtonStyles.LINK)
				.setCustomId('x')
				.setLabel('y')
				.setURL('https://larixy.xyz')
				.toJSON(),
		).toThrow(RangeError);
	});

	it('enforces the custom_id and label limits', () => {
		expect(() => new ButtonBuilder().setCustomId('x'.repeat(101))).toThrow(RangeError);
		expect(() => new ButtonBuilder().setCustomId('')).toThrow(RangeError);
		expect(() => new ButtonBuilder().setLabel('x'.repeat(81))).toThrow(RangeError);
		expect(() => new ButtonBuilder().setURL('ftp://example.com')).toThrow(RangeError);
	});
});

describe('StringSelectMenuBuilder', () => {
	it('builds the exact select JSON the component schema expects', () => {
		const menu = new StringSelectMenuBuilder()
			.setCustomId('pick')
			.setPlaceholder('Elige uno')
			.addOptions(new StringSelectMenuOptionBuilder().setLabel('Uno').setValue('1').setDescription('El primero'), {
				label: 'Dos',
				value: '2',
				default: true,
			})
			.toJSON();
		expect(menu).toEqual({
			type: 3,
			custom_id: 'pick',
			placeholder: 'Elige uno',
			options: [
				{label: 'Uno', value: '1', description: 'El primero'},
				{label: 'Dos', value: '2', default: true},
			],
		});
	});

	it('enforces the option count and value limits', () => {
		const options = Array.from({length: 26}, (_, i) => ({label: `o${i}`, value: `${i}`}));
		expect(() => new StringSelectMenuBuilder().setCustomId('s').addOptions(...options)).toThrow(RangeError);
		expect(() => new StringSelectMenuOptionBuilder().setLabel('x'.repeat(101))).toThrow(RangeError);
		expect(() => new StringSelectMenuOptionBuilder().setValue('x'.repeat(101))).toThrow(RangeError);
		expect(() => new StringSelectMenuBuilder().setCustomId('s').setPlaceholder('x'.repeat(151))).toThrow(RangeError);
	});

	it('rejects min_values above max_values and max_values above the option count', () => {
		const menu = new StringSelectMenuBuilder()
			.setCustomId('s')
			.setMinValues(2)
			.setMaxValues(1)
			.addOptions({label: 'a', value: 'a'});
		expect(() => menu.toJSON()).toThrow(RangeError);
		const tooMany = new StringSelectMenuBuilder().setCustomId('s').setMaxValues(2).addOptions({label: 'a', value: 'a'});
		expect(() => tooMany.toJSON()).toThrow(RangeError);
	});
});

describe('ActionRowBuilder', () => {
	it('builds a row of buttons', () => {
		const row = new ActionRowBuilder()
			.addComponents(
				new ButtonBuilder().setCustomId('yes').setLabel('Sí'),
				new ButtonBuilder().setCustomId('no').setLabel('No').setStyle(ButtonStyles.DANGER),
			)
			.toJSON();
		expect(row).toEqual({
			type: 1,
			components: [
				{type: 2, style: 1, custom_id: 'yes', label: 'Sí'},
				{type: 2, style: 4, custom_id: 'no', label: 'No'},
			],
		});
	});

	it('rejects more than 5 components and a select sharing its row', () => {
		const buttons = Array.from({length: 6}, (_, i) => new ButtonBuilder().setCustomId(`b${i}`).setLabel('x'));
		expect(() => new ActionRowBuilder().addComponents(...buttons)).toThrow(RangeError);
		const mixed = new ActionRowBuilder().addComponents(
			new StringSelectMenuBuilder().setCustomId('s').addOptions({label: 'a', value: 'a'}),
			new ButtonBuilder().setCustomId('b').setLabel('x'),
		);
		expect(() => mixed.toJSON()).toThrow(RangeError);
	});
});

describe('layout builders', () => {
	it('builds text displays and separators', () => {
		expect(new TextDisplayBuilder('Hola **mundo**').toJSON()).toEqual({type: 10, content: 'Hola **mundo**'});
		expect(new SeparatorBuilder().setSpacing(SeparatorSpacing.LARGE).toJSON()).toEqual({type: 14, spacing: 2});
		expect(() => new TextDisplayBuilder().setContent('x'.repeat(4001))).toThrow(RangeError);
	});

	it('builds a container with the exact JSON the schema expects', () => {
		const container = new ContainerBuilder()
			.setAccentColor('#5865f2')
			.addComponents(
				new TextDisplayBuilder('En directo ahora'),
				new ActionRowBuilder().addComponents(
					new ButtonBuilder().setStyle(ButtonStyles.LINK).setLabel('Ver').setURL('https://larixy.xyz'),
				),
			)
			.toJSON();
		expect(container).toEqual({
			type: 17,
			accent_color: 0x5865f2,
			components: [
				{type: 10, content: 'En directo ahora'},
				{type: 1, components: [{type: 2, style: 5, label: 'Ver', url: 'https://larixy.xyz'}]},
			],
		});
	});

	it('rejects containers inside containers and empty containers', () => {
		// The cast bypasses the type-level exclusion to exercise the runtime guard.
		const nested = new ContainerBuilder() as unknown as TextDisplayBuilder;
		expect(() => new ContainerBuilder().addComponents(nested)).toThrow(RangeError);
		expect(() => new ContainerBuilder().toJSON()).toThrow(RangeError);
	});
});

describe('componentToJSON', () => {
	it('normalizes builders and passes plain data through', () => {
		expect(componentToJSON(new TextDisplayBuilder('hola'))).toEqual({
			type: ComponentTypes.TEXT_DISPLAY,
			content: 'hola',
		});
		const data = {type: ComponentTypes.SEPARATOR, divider: false} as const;
		expect(componentToJSON(data)).toBe(data);
	});
});
