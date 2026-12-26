// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID} from '@app/api/BrandedTypes';
import {
	type BoosterStreakEvent,
	type BoosterStreakSlot,
	deriveBoosterStreak,
} from '@app/api/user/profile_badges/BoosterStreak';
import {describe, expect, test} from 'vitest';

const at = (iso: string) => new Date(iso);
const NOW = at('2026-12-26T12:00:00Z');

function event(
	slotId: string,
	type: string,
	effectiveAt: string,
	overrides: Partial<BoosterStreakEvent> = {},
): BoosterStreakEvent {
	return {
		slot_id: slotId,
		type,
		to_guild_id: createGuildID(111n),
		effective_at: at(effectiveAt),
		recorded_at: at(effectiveAt),
		...overrides,
	};
}

function slot(slotId: string, appliedAt: string | null, overrides: Partial<BoosterStreakSlot> = {}): BoosterStreakSlot {
	return {
		slot_id: slotId,
		status: 'active',
		guild_id: createGuildID(111n),
		current_period_end: at('2027-01-15T00:00:00Z'),
		applied_at: appliedAt == null ? null : at(appliedAt),
		...overrides,
	};
}

describe('deriveBoosterStreak', () => {
	test('an applied slot still counting gives an exact streak start', () => {
		const streak = deriveBoosterStreak(
			[event('a', 'applied', '2026-09-01T00:00:00Z')],
			[slot('a', '2026-09-01T00:00:00Z')],
			NOW,
		);
		expect(streak).toEqual({startedAt: at('2026-09-01T00:00:00Z'), lowerBound: false});
	});

	test('moving guilds does not break the streak', () => {
		const streak = deriveBoosterStreak(
			[
				event('a', 'applied', '2026-06-01T00:00:00Z'),
				event('a', 'moved', '2026-10-01T00:00:00Z', {to_guild_id: createGuildID(222n)}),
			],
			[slot('a', '2026-10-01T00:00:00Z')],
			NOW,
		);
		expect(streak).toEqual({startedAt: at('2026-06-01T00:00:00Z'), lowerBound: false});
	});

	test('a short remove-and-reapply gap within the grace does not break it', () => {
		const streak = deriveBoosterStreak(
			[
				event('a', 'applied', '2026-06-01T00:00:00Z'),
				event('a', 'removed', '2026-10-01T00:00:00Z', {to_guild_id: null}),
				event('a', 'applied', '2026-10-03T00:00:00Z'),
			],
			[slot('a', '2026-10-03T00:00:00Z')],
			NOW,
		);
		expect(streak).toEqual({startedAt: at('2026-06-01T00:00:00Z'), lowerBound: false});
	});

	test('a gap past the grace starts a new streak', () => {
		const streak = deriveBoosterStreak(
			[
				event('a', 'applied', '2026-01-01T00:00:00Z'),
				event('a', 'removed', '2026-03-01T00:00:00Z', {to_guild_id: null}),
				event('a', 'applied', '2026-10-01T00:00:00Z'),
			],
			[slot('a', '2026-10-01T00:00:00Z')],
			NOW,
		);
		expect(streak).toEqual({startedAt: at('2026-10-01T00:00:00Z'), lowerBound: false});
	});

	test('late expiry detection never inflates: effective_at rules', () => {
		// Slot A expired effective 2026-03-01 but was only noticed in
		// December; slot B applied in October. The streak is B's, not
		// a bridge across the whole year.
		const streak = deriveBoosterStreak(
			[
				event('a', 'applied', '2026-01-01T00:00:00Z'),
				event('a', 'expired', '2026-03-01T00:00:00Z', {to_guild_id: null, recorded_at: at('2026-12-20T00:00:00Z')}),
				event('b', 'applied', '2026-10-01T00:00:00Z'),
			],
			[slot('b', '2026-10-01T00:00:00Z')],
			NOW,
		);
		expect(streak).toEqual({startedAt: at('2026-10-01T00:00:00Z'), lowerBound: false});
	});

	test('overlapping slots merge into one streak from the earliest start', () => {
		const streak = deriveBoosterStreak(
			[
				event('a', 'applied', '2026-06-01T00:00:00Z'),
				event('b', 'applied', '2026-09-01T00:00:00Z'),
				event('a', 'removed', '2026-11-01T00:00:00Z', {to_guild_id: null}),
			],
			[slot('b', '2026-09-01T00:00:00Z')],
			NOW,
		);
		expect(streak).toEqual({startedAt: at('2026-06-01T00:00:00Z'), lowerBound: false});
	});

	test('backfill events are lower bounds, never exact starts', () => {
		const streak = deriveBoosterStreak(
			[event('a', 'backfill', '2026-09-01T00:00:00Z', {recorded_at: at('2026-12-23T00:00:00Z')})],
			[slot('a', '2026-09-01T00:00:00Z')],
			NOW,
		);
		expect(streak).toEqual({startedAt: at('2026-09-01T00:00:00Z'), lowerBound: true});
	});

	test('no events but a counting applied slot seeds from applied_at as a lower bound', () => {
		const streak = deriveBoosterStreak([], [slot('a', '2026-09-01T00:00:00Z'), slot('b', '2026-11-01T00:00:00Z')], NOW);
		expect(streak).toEqual({startedAt: at('2026-09-01T00:00:00Z'), lowerBound: true});
	});

	test('no counting slot means no streak, whatever the events say', () => {
		const events = [event('a', 'applied', '2026-06-01T00:00:00Z')];
		expect(deriveBoosterStreak(events, [slot('a', null, {status: 'expired', guild_id: null})], NOW)).toBeNull();
		expect(deriveBoosterStreak(events, [slot('a', null, {guild_id: null})], NOW)).toBeNull();
		// Paid period over (past_due grace already spent): not counting.
		expect(
			deriveBoosterStreak(
				events,
				[slot('a', '2026-06-01T00:00:00Z', {status: 'past_due', current_period_end: at('2026-12-20T00:00:00Z')})],
				NOW,
			),
		).toBeNull();
		expect(deriveBoosterStreak([], [], NOW)).toBeNull();
	});

	test('past_due inside the billing grace still counts', () => {
		const streak = deriveBoosterStreak(
			[event('a', 'applied', '2026-06-01T00:00:00Z')],
			[slot('a', '2026-06-01T00:00:00Z', {status: 'past_due', current_period_end: at('2026-12-25T00:00:00Z')})],
			NOW,
		);
		expect(streak).toEqual({startedAt: at('2026-06-01T00:00:00Z'), lowerBound: false});
	});

	test('an uncovered counting slot only moves the start earlier as a lower bound', () => {
		const streak = deriveBoosterStreak(
			[event('b', 'applied', '2026-10-01T00:00:00Z')],
			[slot('a', '2026-06-01T00:00:00Z'), slot('b', '2026-10-01T00:00:00Z')],
			NOW,
		);
		expect(streak).toEqual({startedAt: at('2026-06-01T00:00:00Z'), lowerBound: true});
	});
});
