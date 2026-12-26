// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {BOOST_DAY_MS, slotCountsTowardGuild} from '@app/api/boost/BoostLogic';
import {fetchMany} from '@app/api/database/CassandraQueryExecution';
import type {BoostEventRow, BoostSlotRow} from '@app/api/database/types/BoostTypes';
import {Logger} from '@app/api/Logger';
import {BoostEventsByUser, BoostSlotsByUser} from '@app/api/Tables';
import type {BadgeStreak} from '@app/api/user/profile_badges/BadgeTiers';
import {BOOST_BILLING_GRACE_DAYS, BoostEventTypes} from '@larixy/constants/src/BoostConstants';

/**
 * Booster streak derivation (fase 2 insignias) from the fase 0
 * append-only boost event registry.
 *
 * A user is boosting while at least one of their slots counts toward
 * a guild. Intervals come from events by effective_at only, so lazy
 * expiry detection never inflates a streak: the 3-day billing grace
 * is already inside an expiry's effective_at, and a short move gap
 * (remove, re-apply elsewhere within the same grace) does not break
 * the streak. Backfill starts are lower bounds ("desde al menos"),
 * never invented tenure.
 */

export type BoosterStreakEvent = Pick<
	BoostEventRow,
	'slot_id' | 'type' | 'to_guild_id' | 'effective_at' | 'recorded_at'
>;
export type BoosterStreakSlot = Pick<
	BoostSlotRow,
	'slot_id' | 'status' | 'guild_id' | 'current_period_end' | 'applied_at'
>;

interface CountingInterval {
	start: Date;
	/** Null while the slot still counts; a future end still counts now. */
	end: Date | null;
	lowerBound: boolean;
	slotId: string;
}

const GRACE_MS = BOOST_BILLING_GRACE_DAYS * BOOST_DAY_MS;

/**
 * Counting intervals per slot from its events. Applied opens exact;
 * moved keeps an open interval open (a move is not a break) and
 * opens as a lower bound when no open interval precedes it, since
 * the slot was already counting somewhere before the move; backfill
 * opens as a lower bound at applied_at. Removed/expired close at
 * effective_at. Created/reactivated/past_due do not change counting:
 * an unapplied slot boosts nobody, and past_due keeps counting
 * through the grace already reflected in the expiry effective_at.
 */
function slotIntervals(events: ReadonlyArray<BoosterStreakEvent>, now: Date): Array<CountingInterval> {
	const sorted = [...events].sort(
		(a, b) => a.effective_at.getTime() - b.effective_at.getTime() || a.recorded_at.getTime() - b.recorded_at.getTime(),
	);
	const intervals: Array<CountingInterval> = [];
	const open = new Map<string, CountingInterval>();
	const close = (slotId: string, end: Date) => {
		const interval = open.get(slotId);
		if (!interval) return;
		open.delete(slotId);
		if (end.getTime() > interval.start.getTime()) {
			intervals.push({...interval, end});
		}
	};
	for (const event of sorted) {
		const effectiveAt = event.effective_at;
		switch (event.type) {
			case BoostEventTypes.APPLIED:
			case BoostEventTypes.BACKFILL:
			case BoostEventTypes.MOVED: {
				if (event.to_guild_id == null || effectiveAt.getTime() > now.getTime()) break;
				if (!open.has(event.slot_id)) {
					open.set(event.slot_id, {
						start: effectiveAt,
						end: null,
						lowerBound: event.type !== BoostEventTypes.APPLIED,
						slotId: event.slot_id,
					});
				}
				break;
			}
			case BoostEventTypes.REMOVED:
			case BoostEventTypes.EXPIRED:
				close(event.slot_id, effectiveAt);
				break;
			default:
				break;
		}
	}
	intervals.push(...open.values());
	return intervals;
}

/**
 * The current unbroken booster streak, or null when no slot counts
 * right now. Current slot rows are the truth for "boosting now":
 * events alone never keep a badge alive after the slot stopped
 * counting, and a counting slot with no covering event interval
 * (registry not seeded yet) contributes its applied_at as a lower
 * bound instead of inventing an earlier start.
 */
export function deriveBoosterStreak(
	events: ReadonlyArray<BoosterStreakEvent>,
	slots: ReadonlyArray<BoosterStreakSlot>,
	now: Date,
): BadgeStreak | null {
	const countingSlots = slots.filter((slot) => slotCountsTowardGuild(slot, now));
	if (countingSlots.length === 0) return null;
	const intervals = slotIntervals(events, now).sort((a, b) => a.start.getTime() - b.start.getTime());
	// Merge overlapping intervals, bridging gaps within the grace so
	// a short move or billing hiccup does not break the streak. The
	// merged start keeps the honesty of the interval that opened it.
	interface Segment {
		start: Date;
		end: Date | null;
		lowerBound: boolean;
		/** Slots whose interval is still open at `now` in this segment. */
		openSlotIds: Set<string>;
	}
	const segments: Array<Segment> = [];
	for (const interval of intervals) {
		const last = segments[segments.length - 1];
		if (last && (last.end == null || interval.start.getTime() <= last.end.getTime() + GRACE_MS)) {
			if (last.end != null && (interval.end == null || interval.end.getTime() > last.end.getTime())) {
				last.end = interval.end;
			}
			if (interval.end == null || interval.end.getTime() > now.getTime()) {
				last.openSlotIds.add(interval.slotId);
			}
		} else {
			segments.push({
				start: interval.start,
				end: interval.end,
				lowerBound: interval.lowerBound,
				openSlotIds: new Set(interval.end == null || interval.end.getTime() > now.getTime() ? [interval.slotId] : []),
			});
		}
	}
	const current = segments[segments.length - 1];
	const countingSlotIds = new Set(countingSlots.map((slot) => slot.slot_id));
	const coveredSlotIds = new Set<string>();
	let streak: BadgeStreak | null = null;
	// The segment is current only while one of its still-open slots
	// really counts now; a lost expiry event cannot keep it alive.
	if (current && [...current.openSlotIds].some((slotId) => countingSlotIds.has(slotId))) {
		streak = {startedAt: current.start, lowerBound: current.lowerBound};
		for (const slotId of current.openSlotIds) coveredSlotIds.add(slotId);
	}
	// Counting slots the registry does not cover yet: applied_at is
	// the earliest provable bound of the current stay. It only ever
	// moves the start earlier as a lower bound, or seeds the streak
	// when there are no usable events at all.
	for (const slot of countingSlots) {
		if (coveredSlotIds.has(slot.slot_id) || slot.applied_at == null) continue;
		if (slot.applied_at.getTime() > now.getTime()) continue;
		if (streak == null || slot.applied_at.getTime() < streak.startedAt.getTime()) {
			streak = {startedAt: slot.applied_at, lowerBound: true};
		}
	}
	return streak;
}

const LIST_EVENTS_BY_USER_QUERY = BoostEventsByUser.selectCql({
	where: BoostEventsByUser.where.eq('user_id'),
});
const LIST_SLOTS_BY_USER_QUERY = BoostSlotsByUser.selectCql({
	where: BoostSlotsByUser.where.eq('user_id'),
});

/** Fail-open: a registry read failure means no booster badge, never a broken profile. */
export async function loadBoosterStreak(userId: UserID, now: Date = new Date()): Promise<BadgeStreak | null> {
	try {
		const [events, slots] = await Promise.all([
			fetchMany<BoostEventRow>(LIST_EVENTS_BY_USER_QUERY, {user_id: userId}),
			fetchMany<BoostSlotRow>(LIST_SLOTS_BY_USER_QUERY, {user_id: userId}),
		]);
		return deriveBoosterStreak(events, slots, now);
	} catch (error) {
		Logger.warn({error, userId: userId.toString()}, 'Failed to load booster streak');
		return null;
	}
}
