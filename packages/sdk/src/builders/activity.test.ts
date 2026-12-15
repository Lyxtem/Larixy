// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from 'vitest';
import {ActivityTypes} from '../types/gateway';
import {ActivityBuilder, activityToJSON} from './activity';

describe('ActivityBuilder', () => {
	it('builds a playing activity with details, state and timestamps', () => {
		const start = Date.UTC(2026, 11, 14);
		const activity = ActivityBuilder.playing('Valorant')
			.setDetails('En partida competitiva')
			.setState('En grupo de 3')
			.setStartTimestamp(start)
			.setEndTimestamp(null)
			.toJSON();
		expect(activity).toEqual({
			type: ActivityTypes.PLAYING,
			name: 'Valorant',
			details: 'En partida competitiva',
			state: 'En grupo de 3',
			timestamps: {start, end: null},
		});
	});

	it('supports the other V1 types', () => {
		expect(ActivityBuilder.listening('Spotify').toJSON().type).toBe(2);
		expect(ActivityBuilder.watching('Una película').toJSON().type).toBe(3);
		expect(ActivityBuilder.competing('Torneo').toJSON().type).toBe(5);
	});

	it('enforces the gateway V1 text limits locally', () => {
		expect(() => ActivityBuilder.playing('').toJSON()).toThrow(RangeError);
		expect(() => ActivityBuilder.playing('x'.repeat(65))).not.toThrow();
		expect(() => ActivityBuilder.playing('x'.repeat(65)).toJSON()).toThrow(RangeError);
		expect(() => ActivityBuilder.playing('Ok').setDetails('x'.repeat(129))).toThrow(RangeError);
		expect(() => ActivityBuilder.playing('Ok').setState('con\nsalto')).toThrow(RangeError);
	});

	it('rejects end before start and normalizes plain data', () => {
		expect(() =>
			ActivityBuilder.playing('Ok').setStartTimestamp(2000).setEndTimestamp(1000).toJSON(),
		).toThrow(RangeError);
		const plain = {type: ActivityTypes.PLAYING, name: 'Valorant'} as const;
		expect(activityToJSON(plain)).toBe(plain);
		expect(activityToJSON(ActivityBuilder.from(plain))).toEqual(plain);
	});
});
