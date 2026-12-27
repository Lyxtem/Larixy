// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ValueOf} from '@larixy/constants/src/ValueOf';

/**
 * Server boosts (mejoras): a boost slot is applied to one guild at a
 * time. Levels in V1: 3 boosts unlock the server tag, 7 unlock the
 * vanity URL. Decisions by Lyxtem, 2026-12-12.
 */
export const BOOST_TAG_REQUIRED_COUNT = 3;
export const BOOST_VANITY_REQUIRED_COUNT = 7;
/** Days a guild keeps its boost-granted vanity after dropping below 7. */
export const BOOST_VANITY_GRACE_DAYS = 14;
/**
 * One grace budget per guild, shared by every boost grace: a grace
 * starts at most once every 30 days, consumed when it starts and never
 * refunded by recovering the level. Without this, alternating the same
 * slots between two guilds inside the grace + move-cooldown window
 * kept both vanities alive while paying once (verified 2026-12-22).
 */
export const BOOST_GRACE_BUDGET_DAYS = 30;
/**
 * Days a boost slot keeps counting after its paid period ends when the
 * drop is a billing problem (past_due retry, Premium renewal lapse).
 * The same 3 days Premium itself gets, so the included boost and the
 * Premium streak break together or not at all. Removing a boost by
 * hand and refunds get no grace.
 */
export const BOOST_BILLING_GRACE_DAYS = 3;
/**
 * Days a vanity code stays reserved for its guild after the grace ends
 * without recovering 7 boosts: the link stops working, nobody else can
 * claim the code, and recovering the level inside the reserve brings
 * the same link back without reconfiguring.
 */
export const BOOST_VANITY_RESERVE_DAYS = 30;
/**
 * Days between moving a slot to a different guild, counted from
 * last_moved_at even while the slot is unapplied, so removing a boost
 * and applying it elsewhere cannot skip the wait.
 */
export const BOOST_MOVE_COOLDOWN_DAYS = 3;
/** Price of one extra boost subscription, in cents (US$2.99/month). */
export const BOOST_EXTRA_PRICE_CENTS = 299;
/** Boost slots included with any active Premium (subscription, gift or lifetime). */
export const BOOST_INCLUDED_WITH_PREMIUM_COUNT = 1;
/** Max extra boosts in one purchase (one Polar subscription, N slots). */
export const BOOST_MAX_PURCHASE_QUANTITY = 10;
/** Name/color of the automatic, non-deletable booster role. */
export const BOOSTER_ROLE_NAME = 'Booster';
export const BOOSTER_ROLE_COLOR = 0x8b00ff;
/** Server tag text length cap, in grapheme clusters (what a reader sees as characters). */
export const SERVER_TAG_TEXT_MAX_LENGTH = 4;
/** Server tag icon is one emoji; this caps its encoded length in UTF-16 code units. */
export const SERVER_TAG_ICON_MAX_CODE_UNITS = 16;
/** Minimum hours between server tag changes for one guild (Micup rule). */
export const SERVER_TAG_CHANGE_COOLDOWN_HOURS = 1;
/** Days tag editing stays locked after staff removes an offensive tag. */
export const SERVER_TAG_REMOVAL_LOCK_DAYS = 30;

export const BoostSlotSources = {
	PREMIUM_INCLUDED: 'premium_included',
	EXTRA_SUBSCRIPTION: 'extra_subscription',
} as const;

export type BoostSlotSource = ValueOf<typeof BoostSlotSources>;

export const BoostSlotStatuses = {
	ACTIVE: 'active',
	/** Payment retrying: the boost still counts toward the guild level. */
	PAST_DUE: 'past_due',
	CANCEL_AT_PERIOD_END: 'cancel_at_period_end',
	EXPIRED: 'expired',
} as const;

export type BoostSlotStatus = ValueOf<typeof BoostSlotStatuses>;

/**
 * Ways a guild can hold the VANITY_URL feature. Each path adds only its
 * own source and removes only its own; the feature (and the claimed
 * code) goes away only when the list is empty.
 */
export const VanitySources = {
	BOOST: 'boost',
	PARTNER: 'partner',
	MANUAL: 'manual',
	VERIFIED: 'verified',
} as const;

export type VanitySource = ValueOf<typeof VanitySources>;

/**
 * Append-only boost slot events (fase 0 registro): every slot mutation
 * leaves one, with effective_at (when the fact counts from) separate
 * from recorded_at (when the system noticed), so a lazy expiry or a
 * lost webhook can never inflate a booster streak. 'backfill' marks
 * the day-one snapshot of a slot already applied before the registry
 * existed: its effective_at is the slot's applied_at, a lower bound,
 * never an invented start.
 */
export const BoostEventTypes = {
	CREATED: 'created',
	APPLIED: 'applied',
	MOVED: 'moved',
	REMOVED: 'removed',
	EXPIRED: 'expired',
	REACTIVATED: 'reactivated',
	PAST_DUE: 'past_due',
	BACKFILL: 'backfill',
} as const;

export type BoostEventType = ValueOf<typeof BoostEventTypes>;

/** Why a boost event happened; distinguishes grace-worthy drops. */
export const BoostEventReasons = {
	/** Payment retry/lapse: the 3-day billing grace applies. */
	BILLING_LAPSE: 'billing_lapse',
	/** The owner removed or moved it by hand: no grace. */
	MANUAL_REMOVE: 'manual_remove',
	MOVE: 'move',
	/** Refund/chargeback: cuts instantly, no grace. */
	REFUND: 'refund',
	PURCHASE: 'purchase',
	PREMIUM: 'premium',
	BACKFILL: 'backfill',
} as const;

export type BoostEventReason = ValueOf<typeof BoostEventReasons>;
