// SPDX-License-Identifier: AGPL-3.0-or-later
// Badge inventory ordering adapted from the Micup fork's badge
// inventory endpoints (AGPL-3.0-or-later), rebuilt on Larixy's
// hidden_profile_badges: there is no instance switch, because in
// Larixy badges are identity, not an experiment.

import {
	customBadgeIdFromProfileBadgeKey,
	normalizeBadgeOrder,
	type ProfileBadgeKey,
} from '@larixy/constants/src/BadgeConstants';

/**
 * Cleans a requested badge order before storing it. Built-in kinds
 * are always kept, even while the badge is not held, so the order
 * survives a lapsed subscription or a removed boost and comes back
 * with the badge. Custom keys are kept only while the catalog badge
 * exists, mirroring how hidden_profile_badges drops dead custom
 * keys; Micup drops every unowned key instead.
 */
export function resolveBadgeOrder(
	requested: ReadonlyArray<string>,
	knownCustomBadgeIds: ReadonlySet<string>,
): Array<ProfileBadgeKey> {
	return normalizeBadgeOrder(requested).filter((key) => {
		const customId = customBadgeIdFromProfileBadgeKey(key);
		return customId === null || knownCustomBadgeIds.has(customId);
	});
}

export function badgeOrderCustomIds(order: ReadonlyArray<string>): Array<string> {
	return order.flatMap((key) => {
		const id = customBadgeIdFromProfileBadgeKey(key);
		return id === null ? [] : [id];
	});
}

export function sameBadgeOrder(left: ReadonlyArray<string>, right: ReadonlyArray<string>): boolean {
	return left.length === right.length && left.every((key, index) => key === right[index]);
}
