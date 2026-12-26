// SPDX-License-Identifier: AGPL-3.0-or-later

import {addMonthsUtcClamped, completeMonthsBetween, deriveBadgeTier} from '@app/api/user/profile_badges/BadgeTiers';
import {describe, expect, test} from 'vitest';

const at = (iso: string) => new Date(iso);

describe('addMonthsUtcClamped', () => {
	test('clamps to the end of a shorter month, leap year included', () => {
		expect(addMonthsUtcClamped(at('2026-01-31T10:00:00Z'), 1)).toEqual(at('2026-02-28T10:00:00Z'));
		expect(addMonthsUtcClamped(at('2028-01-31T10:00:00Z'), 1)).toEqual(at('2028-02-29T10:00:00Z'));
		expect(addMonthsUtcClamped(at('2026-08-31T00:00:00Z'), 1)).toEqual(at('2026-09-30T00:00:00Z'));
		expect(addMonthsUtcClamped(at('2026-01-31T00:00:00Z'), 13)).toEqual(at('2027-02-28T00:00:00Z'));
	});

	test('keeps the day when the target month is long enough', () => {
		expect(addMonthsUtcClamped(at('2026-01-15T23:59:59Z'), 3)).toEqual(at('2026-04-15T23:59:59Z'));
		expect(addMonthsUtcClamped(at('2026-12-15T00:00:00Z'), 24)).toEqual(at('2028-12-15T00:00:00Z'));
	});
});

describe('completeMonthsBetween', () => {
	test('counts only whole calendar months', () => {
		expect(completeMonthsBetween(at('2026-01-15T00:00:00Z'), at('2026-04-14T23:59:59Z'))).toBe(2);
		expect(completeMonthsBetween(at('2026-01-15T00:00:00Z'), at('2026-04-15T00:00:00Z'))).toBe(3);
		expect(completeMonthsBetween(at('2026-01-31T00:00:00Z'), at('2026-02-28T00:00:00Z'))).toBe(1);
		expect(completeMonthsBetween(at('2026-01-31T00:00:00Z'), at('2026-03-30T00:00:00Z'))).toBe(1);
		expect(completeMonthsBetween(at('2026-01-31T00:00:00Z'), at('2026-03-31T00:00:00Z'))).toBe(2);
	});

	test('never goes negative', () => {
		expect(completeMonthsBetween(at('2026-06-01T00:00:00Z'), at('2026-01-01T00:00:00Z'))).toBe(0);
	});
});

describe('deriveBadgeTier', () => {
	const start = at('2026-01-15T12:00:00Z');

	test('booster holds tier 0 from day one', () => {
		const tier = deriveBadgeTier({family: 'booster', streakStartedAt: start, lowerBound: false, now: start});
		expect(tier).toMatchObject({currentMonths: 0, currentDays: 0, tierIndex: 0, tierMonths: 0, nextTierMonths: 3});
		expect(tier!.nextTierAt).toEqual(at('2026-04-15T12:00:00Z'));
	});

	test('premium below the first month is the base badge, no tier', () => {
		const tier = deriveBadgeTier({
			family: 'premium',
			streakStartedAt: start,
			lowerBound: false,
			now: at('2026-02-14T12:00:00Z'),
		});
		expect(tier).toMatchObject({currentMonths: 0, tierIndex: null, tierMonths: null, nextTierMonths: 1});
		expect(tier!.daysToNextTier).toBe(1);
	});

	test('tier flips on the monthly anniversary, not the day before', () => {
		for (const months of [1, 3, 6, 12, 24]) {
			const anniversary = addMonthsUtcClamped(start, months);
			const before = deriveBadgeTier({
				family: 'premium',
				streakStartedAt: start,
				lowerBound: false,
				now: new Date(anniversary.getTime() - 1000),
			});
			const onDay = deriveBadgeTier({family: 'premium', streakStartedAt: start, lowerBound: false, now: anniversary});
			expect(onDay!.tierMonths, `${months} months on the day`).toBe(months);
			expect(before!.tierMonths, `${months} months the day before`).not.toBe(months);
			expect(before!.nextTierMonths).toBe(months);
			expect(before!.daysToNextTier).toBe(1);
		}
	});

	test('booster thresholds are 0/3/6/12/24', () => {
		const atMonths = (months: number) =>
			deriveBadgeTier({
				family: 'booster',
				streakStartedAt: start,
				lowerBound: false,
				now: addMonthsUtcClamped(start, months),
			})!;
		expect(atMonths(2).tierMonths).toBe(0);
		expect(atMonths(3).tierMonths).toBe(3);
		expect(atMonths(5).tierMonths).toBe(3);
		expect(atMonths(6).tierMonths).toBe(6);
		expect(atMonths(11).tierMonths).toBe(6);
		expect(atMonths(12).tierMonths).toBe(12);
		expect(atMonths(23).tierMonths).toBe(12);
		expect(atMonths(24).tierMonths).toBe(24);
	});

	test('past 24 months there is no next tier', () => {
		const tier = deriveBadgeTier({
			family: 'premium',
			streakStartedAt: start,
			lowerBound: false,
			now: at('2029-06-01T00:00:00Z'),
		});
		expect(tier).toMatchObject({tierMonths: 24, nextTierMonths: null, nextTierAt: null, daysToNextTier: null});
	});

	test('end-of-month starts reach tiers on the clamped date', () => {
		const jan31 = at('2026-01-31T00:00:00Z');
		const tier = deriveBadgeTier({
			family: 'premium',
			streakStartedAt: jan31,
			lowerBound: false,
			now: at('2026-02-28T00:00:00Z'),
		});
		expect(tier).toMatchObject({currentMonths: 1, tierMonths: 1, nextTierMonths: 3});
		expect(tier!.nextTierAt).toEqual(at('2026-04-30T00:00:00Z'));
	});

	test('a lower bound claims only the minimum proven tier', () => {
		// Bound start proves 2 complete months; the real streak may
		// already pass 3, but that tier is never claimed unproven and
		// the wait reads as an upper bound.
		const tier = deriveBadgeTier({
			family: 'booster',
			streakStartedAt: at('2026-10-15T00:00:00Z'),
			lowerBound: true,
			now: at('2026-12-20T00:00:00Z'),
		});
		expect(tier).toMatchObject({currentMonths: 2, tierMonths: 0, nextTierMonths: 3, lowerBound: true});
		expect(tier!.nextTierAt).toEqual(at('2027-01-15T00:00:00Z'));
		expect(tier!.daysToNextTier).toBe(26);
	});

	test('missing, invalid or future starts do not break', () => {
		expect(deriveBadgeTier({family: 'booster', streakStartedAt: null, lowerBound: false, now: start})).toBeNull();
		expect(
			deriveBadgeTier({family: 'booster', streakStartedAt: new Date(Number.NaN), lowerBound: false, now: start}),
		).toBeNull();
		const future = deriveBadgeTier({
			family: 'premium',
			streakStartedAt: at('2027-01-01T00:00:00Z'),
			lowerBound: false,
			now: start,
		});
		expect(future).toMatchObject({currentMonths: 0, currentDays: 0, tierIndex: null, nextTierMonths: 1});
	});
});
