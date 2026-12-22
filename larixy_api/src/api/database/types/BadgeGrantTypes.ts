// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';

/**
 * One append-only profile badge grant event (fase 0 registro). Before
 * this, staff/partner/bug_hunter/verified derived from flags and
 * custom badges from an id set, with no grant date anywhere. A
 * 'backfill' event means the badge was already held when first seen
 * by the registry: effective_at is that first sighting, so tenure
 * derived from it undercounts and must read "desde al menos".
 */
export interface BadgeGrantEventRow {
	event_id: string;
	user_id: UserID;
	/** Built-in kind (staff, partner, ...) or 'custom'. */
	kind: string;
	custom_badge_id: string | null;
	/** granted | revoked | backfill */
	type: string;
	source: string;
	effective_at: Date;
	recorded_at: Date;
}

export const BADGE_GRANT_EVENT_COLUMNS = [
	'event_id',
	'user_id',
	'kind',
	'custom_badge_id',
	'type',
	'source',
	'effective_at',
	'recorded_at',
] as const satisfies ReadonlyArray<keyof BadgeGrantEventRow>;

export interface BadgeGrantEventByUserRow extends BadgeGrantEventRow {}

export const BADGE_GRANT_EVENT_BY_USER_COLUMNS = BADGE_GRANT_EVENT_COLUMNS;
