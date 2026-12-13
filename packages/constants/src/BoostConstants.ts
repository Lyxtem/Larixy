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
 * Days between moving a slot to a different guild, counted from
 * last_moved_at even while the slot is unapplied, so removing a boost
 * and applying it elsewhere cannot skip the wait.
 */
export const BOOST_MOVE_COOLDOWN_DAYS = 3;
/** Max boosts from the same user counting in the same guild. */
export const BOOST_MAX_PER_USER_PER_GUILD = 2;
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
