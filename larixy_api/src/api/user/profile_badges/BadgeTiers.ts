// SPDX-License-Identifier: AGPL-3.0-or-later
// Tenure tier ladder structure adapted from the Micup fork's profile
// badge tiers (AGPL-3.0-or-later); thresholds, art and copy are
// Larixy's, with no decorative rarity.

/**
 * Pure derivation of badge tenure tiers (fase 2 insignias).
 *
 * A streak start is either exact or a proven lower bound: the real
 * start is on or before it, so the real tenure is at least the
 * calculated one. Lower-bound streaks therefore only ever claim the
 * minimum proven tier, say "desde al menos" for the date and "en
 * como máximo N días" for the next tier, which may in truth already
 * be reached without being provable. The higher tier is never
 * claimed without proof.
 */

export type BadgeTierFamily = 'booster' | 'premium';

/** Tier thresholds in complete calendar months of unbroken streak. */
const BADGE_TIER_MONTHS: Readonly<Record<BadgeTierFamily, ReadonlyArray<number>>> = {
	booster: [0, 3, 6, 12, 24],
	premium: [1, 3, 6, 12, 24],
};

export interface BadgeStreak {
	startedAt: Date;
	/** True when startedAt is a proven lower bound, not the exact start. */
	lowerBound: boolean;
}

export interface BadgeTierDerivation {
	/** Complete calendar months (UTC) from the streak start to now. */
	currentMonths: number;
	/** Complete days from the streak start to now. */
	currentDays: number;
	/** Index into the family ladder, or null below the first tier. */
	tierIndex: number | null;
	/** Months of the current tier, or null below the first tier. */
	tierMonths: number | null;
	nextTierMonths: number | null;
	/** When the next tier is reached counting from the streak start. */
	nextTierAt: Date | null;
	/**
	 * Whole days until the next tier (ceil, at least 1 while it is
	 * still ahead). For a lower-bound streak this is an upper bound:
	 * the real wait can only be shorter.
	 */
	daysToNextTier: number | null;
	lowerBound: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Adds calendar months in UTC, clamping the day to the target
 * month's last day (31 Jan + 1 month = 28/29 Feb). Time of day is
 * preserved.
 */
export function addMonthsUtcClamped(date: Date, months: number): Date {
	const year = date.getUTCFullYear();
	const month = date.getUTCMonth() + months;
	const targetYear = year + Math.floor(month / 12);
	const targetMonth = ((month % 12) + 12) % 12;
	const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
	return new Date(
		Date.UTC(
			targetYear,
			targetMonth,
			Math.min(date.getUTCDate(), lastDay),
			date.getUTCHours(),
			date.getUTCMinutes(),
			date.getUTCSeconds(),
			date.getUTCMilliseconds(),
		),
	);
}

/** Complete calendar months from start to end; 0 when end <= start. */
export function completeMonthsBetween(start: Date, end: Date): number {
	if (end.getTime() <= start.getTime()) return 0;
	let months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
	if (months > 0 && addMonthsUtcClamped(start, months).getTime() > end.getTime()) {
		months -= 1;
	}
	return Math.max(0, months);
}

/**
 * Derives the tier for a streak at `now`. Returns null for a missing
 * or invalid start; a future start clamps to zero tenure instead of
 * breaking. Premium below its first month has no tier (base badge);
 * booster holds tier 0 from day one; past the last threshold there
 * is no next tier.
 */
export function deriveBadgeTier(params: {
	family: BadgeTierFamily;
	streakStartedAt: Date | null | undefined;
	lowerBound: boolean;
	now: Date;
}): BadgeTierDerivation | null {
	const {family, streakStartedAt, lowerBound, now} = params;
	if (streakStartedAt == null || Number.isNaN(streakStartedAt.getTime()) || Number.isNaN(now.getTime())) {
		return null;
	}
	const ladder = BADGE_TIER_MONTHS[family];
	const currentMonths = completeMonthsBetween(streakStartedAt, now);
	const currentDays = Math.max(0, Math.floor((now.getTime() - streakStartedAt.getTime()) / DAY_MS));
	let tierIndex: number | null = null;
	for (let index = 0; index < ladder.length; index += 1) {
		if (currentMonths >= ladder[index]!) tierIndex = index;
	}
	const nextTierIndex = tierIndex == null ? 0 : tierIndex + 1;
	const nextTierMonths = nextTierIndex < ladder.length ? ladder[nextTierIndex]! : null;
	const nextTierAt = nextTierMonths == null ? null : addMonthsUtcClamped(streakStartedAt, nextTierMonths);
	const daysToNextTier =
		nextTierAt == null ? null : Math.max(1, Math.ceil((nextTierAt.getTime() - now.getTime()) / DAY_MS));
	return {
		currentMonths,
		currentDays,
		tierIndex,
		tierMonths: tierIndex == null ? null : ladder[tierIndex]!,
		nextTierMonths,
		nextTierAt,
		daysToNextTier,
		lowerBound,
	};
}
