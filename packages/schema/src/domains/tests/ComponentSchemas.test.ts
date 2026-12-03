// SPDX-License-Identifier: AGPL-3.0-or-later

import {MessageFlags} from '@larixy/constants/src/ChannelConstants';
import {
	collectComponentCustomIds,
	countMessageComponents,
	MessageComponentConstraintsSchema,
	MessageComponentsSchema,
} from '@larixy/schema/src/domains/message/ComponentSchemas';
import {
	MessageRequestSchema,
	MessageUpdateRequestSchema,
} from '@larixy/schema/src/domains/message/MessageRequestSchemas';
import {describe, expect, it} from 'vitest';

const button = (overrides: Record<string, unknown> = {}) => ({
	type: 2,
	style: 1,
	label: 'Confirm',
	custom_id: 'confirm',
	...overrides,
});

const actionRow = (components: Array<unknown>) => ({type: 1, components});

const stringSelect = (overrides: Record<string, unknown> = {}) => ({
	type: 3,
	custom_id: 'pick_one',
	options: [
		{label: 'First', value: 'first'},
		{label: 'Second', value: 'second'},
	],
	...overrides,
});

const textDisplay = (content: string) => ({type: 10, content});

describe('MessageComponentsSchema', () => {
	it('accepts a full MVP components V2 tree', () => {
		const tree = [
			{
				type: 17,
				accent_color: 0x5865f2,
				components: [
					textDisplay('# Directo en curso'),
					{type: 14, divider: true, spacing: 1},
					actionRow([
						button(),
						button({style: 5, label: 'Ver directo', custom_id: undefined, url: 'https://example.com/live'}),
					]),
					actionRow([stringSelect()]),
				],
			},
		];
		const result = MessageComponentsSchema.safeParse(tree);
		expect(result.success).toBe(true);
		if (!result.success) return;
		expect(countMessageComponents(result.data)).toBe(8);
		expect(collectComponentCustomIds(result.data)).toEqual(['confirm', 'pick_one']);
	});

	it('accepts classic action rows with buttons', () => {
		const rows = Array.from({length: 5}, (_, i) => actionRow([button({custom_id: `btn_${i}`})]));
		expect(MessageComponentsSchema.safeParse(rows).success).toBe(true);
	});

	it('rejects more than 40 top-level components', () => {
		const tree = Array.from({length: 41}, () => textDisplay('hello'));
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects more than 40 components counting nested children', () => {
		const tree = [
			{
				type: 17,
				components: Array.from({length: 40}, () => textDisplay('hello')),
			},
		];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects duplicate custom_ids across the tree', () => {
		const tree = [actionRow([button()]), actionRow([button({label: 'Other'})])];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects a container inside a container', () => {
		const tree = [{type: 17, components: [{type: 17, components: [textDisplay('nested')]}]}];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects combined text display content over 4000 characters', () => {
		const tree = [textDisplay('a'.repeat(2500)), textDisplay('b'.repeat(2500))];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects a components payload over 32 KB of JSON', () => {
		const fatOption = {label: 'l'.repeat(100), value: 'v'.repeat(100), description: 'd'.repeat(100)};
		const tree = [
			{
				type: 17,
				components: Array.from({length: 5}, (_, i) =>
					actionRow([
						stringSelect({
							custom_id: `select_${i}`,
							options: Array.from({length: 25}, () => fatOption),
						}),
					]),
				),
			},
		];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});
});

describe('component field rules', () => {
	it('rejects a link button without a url', () => {
		const tree = [actionRow([button({style: 5, custom_id: undefined})])];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects a link button with a custom_id', () => {
		const tree = [actionRow([button({style: 5, url: 'https://example.com'})])];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects a non-link button without a custom_id', () => {
		const tree = [actionRow([button({custom_id: undefined})])];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects a button label over 80 characters', () => {
		const tree = [actionRow([button({label: 'a'.repeat(81)})])];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('accepts an emoji-only button', () => {
		const tree = [actionRow([button({label: undefined, emoji: {name: '🔥'}})])];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(true);
	});

	it('rejects a select with more than 25 options', () => {
		const tree = [
			actionRow([stringSelect({options: Array.from({length: 26}, (_, i) => ({label: `O${i}`, value: `o${i}`}))})]),
		];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects a select whose min_values exceeds max_values', () => {
		const tree = [actionRow([stringSelect({min_values: 2, max_values: 1})])];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects an action row mixing a select with buttons', () => {
		const tree = [actionRow([stringSelect(), button()])];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects an action row with more than 5 buttons', () => {
		const tree = [actionRow(Array.from({length: 6}, (_, i) => button({custom_id: `b${i}`})))];
		expect(MessageComponentsSchema.safeParse(tree).success).toBe(false);
	});

	it('rejects an unknown component type', () => {
		expect(MessageComponentsSchema.safeParse([{type: 9, components: []}]).success).toBe(false);
	});
});

describe('MessageComponentConstraintsSchema', () => {
	it('accepts a V2 message made only of components', () => {
		const result = MessageComponentConstraintsSchema.safeParse({
			flags: MessageFlags.IS_COMPONENTS_V2,
			components: [{type: 17, components: [textDisplay('Solo componentes')]}],
		});
		expect(result.success).toBe(true);
	});

	it('rejects a V2 message with text content', () => {
		const result = MessageComponentConstraintsSchema.safeParse({
			flags: MessageFlags.IS_COMPONENTS_V2,
			content: 'texto',
			components: [textDisplay('hola')],
		});
		expect(result.success).toBe(false);
	});

	it('rejects a V2 message with embeds', () => {
		const result = MessageComponentConstraintsSchema.safeParse({
			flags: MessageFlags.IS_COMPONENTS_V2,
			embeds: [{title: 'embed'}],
			components: [textDisplay('hola')],
		});
		expect(result.success).toBe(false);
	});

	it('rejects non-action-row components without the V2 flag', () => {
		const result = MessageComponentConstraintsSchema.safeParse({
			flags: 0,
			content: 'texto',
			components: [{type: 17, components: [textDisplay('hola')]}],
		});
		expect(result.success).toBe(false);
	});

	it('rejects more than 5 action rows without the V2 flag', () => {
		const result = MessageComponentConstraintsSchema.safeParse({
			flags: 0,
			content: 'texto',
			components: Array.from({length: 6}, (_, i) => actionRow([button({custom_id: `b${i}`})])),
		});
		expect(result.success).toBe(false);
	});

	it('accepts classic mode: content, embeds and up to 5 action rows', () => {
		const result = MessageComponentConstraintsSchema.safeParse({
			flags: 0,
			content: 'texto',
			embeds: [{title: 'embed'}],
			components: Array.from({length: 5}, (_, i) => actionRow([button({custom_id: `b${i}`})])),
		});
		expect(result.success).toBe(true);
	});
});

describe('message schema wiring', () => {
	it('accepts components in a message create request', () => {
		const result = MessageRequestSchema.safeParse({
			components: [actionRow([button()])],
		});
		expect(result.success).toBe(true);
	});

	it('accepts components in a message update request', () => {
		const result = MessageUpdateRequestSchema.safeParse({
			components: [actionRow([button()])],
		});
		expect(result.success).toBe(true);
	});

	it('uses the Discord-compatible flag values', () => {
		expect(MessageFlags.EPHEMERAL).toBe(1 << 6);
		expect(MessageFlags.IS_COMPONENTS_V2).toBe(1 << 15);
	});
});
