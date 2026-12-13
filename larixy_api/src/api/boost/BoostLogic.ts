// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	BOOST_MAX_PER_USER_PER_GUILD,
	BOOST_MOVE_COOLDOWN_DAYS,
	BOOST_TAG_REQUIRED_COUNT,
	BOOST_VANITY_GRACE_DAYS,
	BOOST_VANITY_REQUIRED_COUNT,
	BoostSlotStatuses,
	type VanitySource,
	VanitySources,
} from '@larixy/constants/src/BoostConstants';
import {GuildFeatures} from '@larixy/constants/src/GuildConstants';

export const BOOST_DAY_MS = 24 * 60 * 60 * 1000;

/** V1 levels: 0 below 3 boosts, 1 (server tag) at 3+, 2 (vanity) at 7+. */
export function boostLevelForCount(count: number): 0 | 1 | 2 {
	if (count >= BOOST_VANITY_REQUIRED_COUNT) return 2;
	if (count >= BOOST_TAG_REQUIRED_COUNT) return 1;
	return 0;
}

export interface SlotCountingFields {
	status: string;
	guild_id: unknown;
	current_period_end: Date | null;
}

/**
 * Whether a slot currently counts toward its guild's level. past_due
 * counts: while the payment processor retries the charge the guild
 * keeps its level, exactly like Premium is not cut at the first card
 * failure. A slot whose paid period already ended does not count,
 * except past_due, whose period end is in the past by definition.
 */
export function slotCountsTowardGuild(slot: SlotCountingFields, now: Date): boolean {
	if (slot.guild_id == null) return false;
	if (
		slot.status !== BoostSlotStatuses.ACTIVE &&
		slot.status !== BoostSlotStatuses.PAST_DUE &&
		slot.status !== BoostSlotStatuses.CANCEL_AT_PERIOD_END
	) {
		return false;
	}
	if (
		slot.status !== BoostSlotStatuses.PAST_DUE &&
		slot.current_period_end != null &&
		slot.current_period_end.getTime() <= now.getTime()
	) {
		return false;
	}
	return true;
}

/**
 * Whether the sweep should expire an extra slot: its paid period ended
 * and it is not past_due (a retrying payment only expires when the
 * subscription is finally canceled/revoked, which arrives by webhook).
 */
export function isExtraSlotPeriodExpired(slot: {status: string; current_period_end: Date | null}, now: Date): boolean {
	if (slot.status === BoostSlotStatuses.EXPIRED || slot.status === BoostSlotStatuses.PAST_DUE) {
		return false;
	}
	return slot.current_period_end != null && slot.current_period_end.getTime() <= now.getTime();
}

export interface MoveDecision {
	allowed: boolean;
	/** When the slot may move again, if the cooldown blocks it now. */
	retry_at: Date | null;
}

/**
 * The 3-day move rule. Applying for the first time (no last_moved_at)
 * never waits; removing a slot never waits and never touches
 * last_moved_at, so remove-then-apply-elsewhere still waits out the
 * cooldown from the last move, even while the slot is unapplied.
 * Re-applying to the guild the slot is already in is a no-op and
 * always allowed.
 */
export function canMoveSlot(params: {
	lastMovedAt: Date | null;
	currentGuildId: string | null;
	targetGuildId: string | null;
	now: Date;
}): MoveDecision {
	const {lastMovedAt, currentGuildId, targetGuildId, now} = params;
	if (targetGuildId == null || targetGuildId === currentGuildId || lastMovedAt == null) {
		return {allowed: true, retry_at: null};
	}
	const retryAt = new Date(lastMovedAt.getTime() + BOOST_MOVE_COOLDOWN_DAYS * BOOST_DAY_MS);
	return now.getTime() >= retryAt.getTime() ? {allowed: true, retry_at: null} : {allowed: false, retry_at: retryAt};
}

/** When the slot may next move to a different guild, or null if it may now. */
export function slotMoveAvailableAt(lastMovedAt: Date | null, now: Date): Date | null {
	if (lastMovedAt == null) return null;
	const retryAt = new Date(lastMovedAt.getTime() + BOOST_MOVE_COOLDOWN_DAYS * BOOST_DAY_MS);
	return now.getTime() >= retryAt.getTime() ? null : retryAt;
}

/**
 * Per-user-per-guild cap: at most BOOST_MAX_PER_USER_PER_GUILD counting
 * boosts from the same user in one guild, so a vanity is earned by a
 * community and not bought by one account alone. The slot being moved
 * does not count against itself.
 */
export function exceedsPerGuildCap(params: {
	guildSlots: ReadonlyArray<{slot_id: string; user_id: unknown} & SlotCountingFields>;
	userId: string;
	movingSlotId: string;
	now: Date;
}): boolean {
	let mine = 0;
	for (const slot of params.guildSlots) {
		if (slot.slot_id === params.movingSlotId) continue;
		if (String(slot.user_id) !== params.userId) continue;
		if (slotCountsTowardGuild(slot, params.now)) mine += 1;
	}
	return mine >= BOOST_MAX_PER_USER_PER_GUILD;
}

export function addVanitySource(sources: Iterable<string>, source: VanitySource): Array<string> {
	const next = new Set(sources);
	next.add(source);
	return Array.from(next);
}

export function removeVanitySource(sources: Iterable<string>, source: VanitySource): Array<string> {
	const next = new Set(sources);
	next.delete(source);
	return Array.from(next);
}

/**
 * Origin inferred for a guild that already holds VANITY_URL but has no
 * recorded sources (granted before boosts existed). Backfill: partner
 * if PARTNERED, verified if VERIFIED, otherwise a manual grant. This
 * runs before any recalculation can strip the feature, so nobody
 * loses a vanity they already had on day one.
 */
export function inferLegacyVanitySource(features: Iterable<string>): VanitySource {
	const set = new Set(features);
	if (set.has(GuildFeatures.PARTNERED)) return VanitySources.PARTNER;
	if (set.has(GuildFeatures.VERIFIED)) return VanitySources.VERIFIED;
	return VanitySources.MANUAL;
}

export type VanityGraceAction = 'none' | 'grant_boost_source' | 'start_grace' | 'in_grace' | 'expire_grace';

export interface VanityGraceTransition {
	sources: Array<string>;
	grace_until: Date | null;
	action: VanityGraceAction;
}

/**
 * Vanity-by-boosts state machine for one recalculation:
 * - At 7+ the boost source is present and any grace is cancelled.
 * - Dropping below 7 with the boost source starts a 14-day grace; the
 *   source (and the vanity) stays while the grace runs.
 * - Grace expiring below 7 removes only the boost source; other
 *   sources keep the vanity alive.
 * - Below 7 without the boost source there is nothing to grace.
 */
export function vanityGraceTransition(params: {
	boostCount: number;
	sources: Iterable<string>;
	graceUntil: Date | null;
	now: Date;
}): VanityGraceTransition {
	const {boostCount, graceUntil, now} = params;
	const sources = new Set(params.sources);
	if (boostCount >= BOOST_VANITY_REQUIRED_COUNT) {
		const hadBoost = sources.has(VanitySources.BOOST);
		sources.add(VanitySources.BOOST);
		return {
			sources: Array.from(sources),
			grace_until: null,
			action: hadBoost && graceUntil == null ? 'none' : 'grant_boost_source',
		};
	}
	if (!sources.has(VanitySources.BOOST)) {
		return {sources: Array.from(sources), grace_until: null, action: 'none'};
	}
	if (graceUntil == null) {
		return {
			sources: Array.from(sources),
			grace_until: new Date(now.getTime() + BOOST_VANITY_GRACE_DAYS * BOOST_DAY_MS),
			action: 'start_grace',
		};
	}
	if (graceUntil.getTime() > now.getTime()) {
		return {sources: Array.from(sources), grace_until: graceUntil, action: 'in_grace'};
	}
	sources.delete(VanitySources.BOOST);
	return {sources: Array.from(sources), grace_until: null, action: 'expire_grace'};
}
