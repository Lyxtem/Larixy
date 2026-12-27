// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ValueOf} from '@larixy/constants/src/ValueOf';

export const CustomBadgeTypes = {
	USER: 'user',
	GUILD: 'guild',
} as const;

export type CustomBadgeType = ValueOf<typeof CustomBadgeTypes>;

export const CUSTOM_BADGES_PER_USER_CEILING = 1000;
export const CUSTOM_BADGES_PER_GUILD_CEILING = 200;
export const DEFAULT_CUSTOM_BADGES_PER_USER = 100;
export const DEFAULT_CUSTOM_BADGES_PER_GUILD = 50;
export const DISCOVERY_GUILD_BADGE_LIMIT = 100;
export const CUSTOM_BADGE_LOOKUP_IDS_MAX = 100;
export const CUSTOM_BADGE_PAGE_LIMIT_MAX = 200;
export const CUSTOM_BADGE_PAGE_LIMIT_DEFAULT = 100;
export const CUSTOM_BADGE_REORDER_IDS_MAX = 1000;
export const CUSTOM_BADGE_NAME_MAX_LENGTH = 64;
export const CUSTOM_BADGE_DESCRIPTION_MAX_LENGTH = 256;
const PROFILE_BADGE_KINDS = [
	'staff',
	'partner',
	'bug_hunter',
	'verified',
	'operator_pass',
	'visionary',
	'visionary_number',
	'plutonium',
	'premium',
	'booster',
] as const;

export type ProfileBadgeKind = (typeof PROFILE_BADGE_KINDS)[number];

export type ProfileBadgeKey = ProfileBadgeKind | `custom:${string}`;

export const MAX_HIDDEN_PROFILE_BADGES = PROFILE_BADGE_KINDS.length + CUSTOM_BADGES_PER_USER_CEILING;

/**
 * Cap for the stored badge_order list. It matches the hidden list cap
 * instead of Micup's 64 keys, because a Larixy user can hold up to
 * CUSTOM_BADGES_PER_USER_CEILING custom badges and every held badge
 * must be orderable.
 */
export const MAX_BADGE_ORDER_KEYS = PROFILE_BADGE_KINDS.length + CUSTOM_BADGES_PER_USER_CEILING;

export const BUILT_IN_GUILD_BADGE_KINDS = ['verified', 'partnered', 'discoverable'] as const;

export type BuiltInGuildBadgeKind = (typeof BUILT_IN_GUILD_BADGE_KINDS)[number];

// 'booster' is hideable like every profile kind but not replaceable
// until its tier art is approved and ships as a built-in asset.
const REPLACEABLE_PROFILE_BADGE_KINDS = [
	'staff',
	'partner',
	'bug_hunter',
	'verified',
	'operator_pass',
	'visionary',
	'premium',
] as const satisfies ReadonlyArray<ProfileBadgeKind>;

export type ReplaceableProfileBadgeKind = (typeof REPLACEABLE_PROFILE_BADGE_KINDS)[number];

export type BuiltInBadgeKind = ReplaceableProfileBadgeKind | `guild_${BuiltInGuildBadgeKind}`;

export const BUILT_IN_BADGE_KINDS = [
	...REPLACEABLE_PROFILE_BADGE_KINDS,
	'guild_verified',
	'guild_partnered',
	'guild_discoverable',
] as const satisfies ReadonlyArray<BuiltInBadgeKind>;

export const HIDEABLE_BUILT_IN_BADGE_KINDS = [
	...PROFILE_BADGE_KINDS,
	'guild_verified',
	'guild_partnered',
	'guild_discoverable',
] as const;

export type HideableBuiltInBadgeKind = (typeof HIDEABLE_BUILT_IN_BADGE_KINDS)[number];

export function isHideableBuiltInBadgeKind(
	kind: BuiltInBadgeKind | ProfileBadgeKind,
): kind is HideableBuiltInBadgeKind {
	return (HIDEABLE_BUILT_IN_BADGE_KINDS as ReadonlyArray<string>).includes(kind);
}

export function isProfileBadgeKind(kind: string): kind is ProfileBadgeKind {
	return (PROFILE_BADGE_KINDS as ReadonlyArray<string>).includes(kind);
}

export function isReplaceableProfileBadgeKind(
	kind: BuiltInBadgeKind | ProfileBadgeKind,
): kind is ReplaceableProfileBadgeKind {
	return (REPLACEABLE_PROFILE_BADGE_KINDS as ReadonlyArray<string>).includes(kind);
}

export const PREMIUM_PROFILE_BADGE_KINDS: ReadonlyArray<ProfileBadgeKind> = ['plutonium', 'visionary', 'premium'];

const CUSTOM_PROFILE_BADGE_KEY_PREFIX = 'custom:';

export function customProfileBadgeKey(badgeId: string): ProfileBadgeKey {
	return `${CUSTOM_PROFILE_BADGE_KEY_PREFIX}${badgeId}`;
}

export function customBadgeIdFromProfileBadgeKey(key: string): string | null {
	if (!key.startsWith(CUSTOM_PROFILE_BADGE_KEY_PREFIX)) return null;
	const id = key.slice(CUSTOM_PROFILE_BADGE_KEY_PREFIX.length);
	return /^[0-9]{1,20}$/.test(id) ? id : null;
}

export function isProfileBadgeKey(key: string): key is ProfileBadgeKey {
	return (PROFILE_BADGE_KINDS as ReadonlyArray<string>).includes(key) || customBadgeIdFromProfileBadgeKey(key) !== null;
}

/**
 * Badge inventory ordering, adapted from the Micup fork's badge
 * inventory (AGPL-3.0-or-later): the owner stores an ordered list of
 * badge keys, and every surface lists badges in that order. Keys the
 * owner never ordered keep their default relative order after the
 * ordered ones, so a newly earned badge appears at the end instead
 * of jumping to the front.
 */
export function normalizeBadgeOrder(keys: ReadonlyArray<string>): Array<ProfileBadgeKey> {
	const seen = new Set<string>();
	const order: Array<ProfileBadgeKey> = [];
	for (const key of keys) {
		if (!isProfileBadgeKey(key) || seen.has(key)) continue;
		seen.add(key);
		order.push(key);
		if (order.length >= MAX_BADGE_ORDER_KEYS) break;
	}
	return order;
}

export function sortByBadgeOrder<T>(
	items: ReadonlyArray<T>,
	order: ReadonlyArray<string>,
	keyOf: (item: T) => string,
): Array<T> {
	if (order.length === 0) return [...items];
	const rank = new Map<string, number>();
	order.forEach((key, index) => {
		if (!rank.has(key)) rank.set(key, index);
	});
	return items
		.map((item, index) => ({item, index, rank: rank.get(keyOf(item))}))
		.sort((left, right) => {
			if (left.rank !== undefined && right.rank !== undefined) return left.rank - right.rank;
			if (left.rank !== undefined) return -1;
			if (right.rank !== undefined) return 1;
			return left.index - right.index;
		})
		.map(({item}) => item);
}
