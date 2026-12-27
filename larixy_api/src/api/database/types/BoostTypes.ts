// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, RoleID, UserID} from '@app/api/BrandedTypes';

/**
 * One boost a user owns. A slot counts toward exactly one guild at a
 * time (guild_id) or none. source: premium_included (the slot every
 * active Premium carries) or extra_subscription (a Polar subscription
 * of its own, PR C). status: active, past_due (still counts while the
 * payment retries), cancel_at_period_end or expired.
 *
 * last_moved_at is set when the slot is applied to a guild and is
 * never cleared or moved by removing it: the 3-day move cooldown runs
 * from the last move even while the slot sits unapplied.
 */
export interface BoostSlotRow {
	slot_id: string;
	user_id: UserID;
	source: string;
	polar_subscription_id: string | null;
	status: string;
	current_period_end: Date | null;
	guild_id: GuildID | null;
	applied_at: Date | null;
	last_moved_at: Date | null;
	created_at: Date;
	updated_at: Date;
}

export const BOOST_SLOT_COLUMNS = [
	'slot_id',
	'user_id',
	'source',
	'polar_subscription_id',
	'status',
	'current_period_end',
	'guild_id',
	'applied_at',
	'last_moved_at',
	'created_at',
	'updated_at',
] as const satisfies ReadonlyArray<keyof BoostSlotRow>;

export interface BoostSlotByUserRow extends BoostSlotRow {}

export const BOOST_SLOT_BY_USER_COLUMNS = BOOST_SLOT_COLUMNS;

/** Mirror row, written only while the slot is applied to a guild. */
export interface BoostSlotByGuildRow extends BoostSlotRow {
	guild_id: GuildID;
}

export const BOOST_SLOT_BY_GUILD_COLUMNS = BOOST_SLOT_COLUMNS;

/** Mirror row for extra boosts, keyed by their Polar subscription. */
export interface BoostSlotByPolarSubscriptionRow extends BoostSlotRow {
	polar_subscription_id: string;
}

export const BOOST_SLOT_BY_POLAR_SUBSCRIPTION_COLUMNS = BOOST_SLOT_COLUMNS;

/**
 * Derived per-guild boost state. boost_count is a cache recomputed
 * from the slots (the source of truth). vanity_sources lists every
 * path currently granting VANITY_URL (boost, partner, manual,
 * verified); the feature and the claimed code are released only when
 * the list empties. tag_text/tag_icon keep the configured server tag
 * even while the guild is below the tag level.
 */
export interface GuildBoostStateRow {
	guild_id: GuildID;
	boost_count: number;
	tag_unlocked_at: Date | null;
	vanity_unlocked_at: Date | null;
	vanity_grace_until: Date | null;
	vanity_sources: Set<string> | null;
	tag_text: string | null;
	tag_icon: string | null;
	tag_updated_at: Date | null;
	/** Normalized text/icon staff last removed, kept for the lock window. */
	tag_removed_text: string | null;
	tag_removed_icon: string | null;
	/** While in the future, the tag cannot be edited at all (staff removal). */
	tag_edit_locked_until: Date | null;
	/** Automatic booster role, created on first boost; null until then. */
	booster_role_id: RoleID | null;
	/**
	 * When the guild last consumed its grace budget (one grace start
	 * every 30 days, shared). Null on rows written before the budget
	 * existed; a grace already running then infers it as
	 * vanity_grace_until - 14 days on first recalculation.
	 */
	grace_last_used_at: Date | null;
	/**
	 * While set and in the future, the vanity code stays claimed by
	 * this guild but the link is closed (grace ended below 7 boosts).
	 * Recovering 7 inside the reserve reopens the same link; after it,
	 * the code is released for anyone to claim.
	 */
	vanity_reserved_until: Date | null;
	updated_at: Date;
}

export const GUILD_BOOST_STATE_COLUMNS = [
	'guild_id',
	'boost_count',
	'tag_unlocked_at',
	'vanity_unlocked_at',
	'vanity_grace_until',
	'vanity_sources',
	'tag_text',
	'tag_icon',
	'tag_updated_at',
	'tag_removed_text',
	'tag_removed_icon',
	'tag_edit_locked_until',
	'booster_role_id',
	'grace_last_used_at',
	'vanity_reserved_until',
	'updated_at',
] as const satisfies ReadonlyArray<keyof GuildBoostStateRow>;

/**
 * One append-only boost slot event. effective_at is when the fact
 * counts from (for an expiry: when the paid time plus billing grace
 * ran out); recorded_at is when the system noticed, which can be much
 * later when expiry is lazy or a webhook was lost. Streaks derive
 * from effective_at only, so late detection never inflates them.
 */
export interface BoostEventRow {
	event_id: string;
	user_id: UserID;
	slot_id: string;
	type: string;
	reason: string | null;
	source: string;
	polar_subscription_id: string | null;
	from_guild_id: GuildID | null;
	to_guild_id: GuildID | null;
	effective_at: Date;
	recorded_at: Date;
}

export const BOOST_EVENT_COLUMNS = [
	'event_id',
	'user_id',
	'slot_id',
	'type',
	'reason',
	'source',
	'polar_subscription_id',
	'from_guild_id',
	'to_guild_id',
	'effective_at',
	'recorded_at',
] as const satisfies ReadonlyArray<keyof BoostEventRow>;

export interface BoostEventByUserRow extends BoostEventRow {}

export const BOOST_EVENT_BY_USER_COLUMNS = BOOST_EVENT_COLUMNS;

/** Mirror row per guild involved, so a guild's boost history is one query. */
export interface BoostEventByGuildRow extends BoostEventRow {
	guild_id: GuildID;
}

export const BOOST_EVENT_BY_GUILD_COLUMNS = [...BOOST_EVENT_COLUMNS, 'guild_id'] as const satisfies ReadonlyArray<
	keyof BoostEventByGuildRow
>;
