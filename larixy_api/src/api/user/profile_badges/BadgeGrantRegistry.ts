// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import type {UserID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchMany} from '@app/api/database/CassandraQueryExecution';
import type {BadgeGrantEventRow} from '@app/api/database/types/BadgeGrantTypes';
import {Logger} from '@app/api/Logger';
import {BadgeGrantEventsByUser} from '@app/api/Tables';
import type {BadgeTenure} from '@app/api/user/profile_badges/ProfileBadgeRegistry';
import {UserFlags} from '@larixy/constants/src/UserConstants';

const LIST_EVENTS_BY_USER_QUERY = BadgeGrantEventsByUser.selectCql({
	where: BadgeGrantEventsByUser.where.eq('user_id'),
});

/** Built-in badge kinds that derive from a user flag, with no other date. */
const FLAG_BADGE_KINDS: ReadonlyArray<{kind: string; flag: bigint}> = [
	{kind: 'staff', flag: UserFlags.STAFF},
	{kind: 'partner', flag: UserFlags.PARTNER},
	{kind: 'bug_hunter', flag: UserFlags.BUG_HUNTER},
	{kind: 'verified', flag: UserFlags.VERIFIED},
];

export interface BadgeGrantEventInput {
	userId: UserID;
	kind: string;
	customBadgeId?: string | null;
	type: 'granted' | 'revoked' | 'backfill';
	source: string;
	effectiveAt: Date;
}

/**
 * Appends badge grant events. Best-effort: a registry failure is
 * logged but never blocks the grant itself; the backfill seed on the
 * next touch re-establishes a lower-bound date.
 */
export async function recordBadgeGrantEvents(events: Array<BadgeGrantEventInput>): Promise<void> {
	if (events.length === 0) return;
	const recordedAt = new Date();
	try {
		const batch = new BatchBuilder();
		for (const event of events) {
			const row: BadgeGrantEventRow = {
				event_id: randomUUID(),
				user_id: event.userId,
				kind: event.kind,
				custom_badge_id: event.customBadgeId ?? null,
				type: event.type,
				source: event.source,
				effective_at: event.effectiveAt,
				recorded_at: recordedAt,
			};
			batch.addPrepared(BadgeGrantEventsByUser.insert(row));
		}
		await batch.execute();
	} catch (error) {
		Logger.error({error, count: events.length}, 'Failed to append badge grant events');
	}
}

export async function listBadgeGrantEvents(userId: UserID): Promise<Array<BadgeGrantEventRow>> {
	return fetchMany<BadgeGrantEventRow>(LIST_EVENTS_BY_USER_QUERY, {user_id: userId});
}

function eventKey(kind: string, customBadgeId: string | null): string {
	return customBadgeId ? `custom:${customBadgeId}` : kind;
}

/**
 * Seeds a backfill event for each held badge with no registry history
 * yet. Effective at first sighting: tenure derived from it is a lower
 * bound ("desde al menos"), never an invented grant date.
 */
export async function seedBadgeGrantBackfill(
	userId: UserID,
	held: Array<{kind: string; customBadgeId?: string | null}>,
	now: Date = new Date(),
): Promise<void> {
	if (held.length === 0) return;
	try {
		const existing = await listBadgeGrantEvents(userId);
		const known = new Set(existing.map((event) => eventKey(event.kind, event.custom_badge_id)));
		const missing = held.filter((entry) => !known.has(eventKey(entry.kind, entry.customBadgeId ?? null)));
		await recordBadgeGrantEvents(
			missing.map((entry) => ({
				userId,
				kind: entry.kind,
				customBadgeId: entry.customBadgeId ?? null,
				type: 'backfill' as const,
				source: 'backfill',
				effectiveAt: now,
			})),
		);
	} catch (error) {
		Logger.warn({error, userId: userId.toString()}, 'Failed to seed badge grant backfill');
	}
}

/** Records granted/revoked for flag badges that changed, seeds the rest held. */
export async function recordBadgeFlagChanges(params: {
	userId: UserID;
	beforeFlags: bigint;
	afterFlags: bigint;
	source: string;
	now?: Date;
}): Promise<void> {
	const now = params.now ?? new Date();
	const events: Array<BadgeGrantEventInput> = [];
	const heldUnchanged: Array<{kind: string}> = [];
	for (const {kind, flag} of FLAG_BADGE_KINDS) {
		const before = (params.beforeFlags & flag) !== 0n;
		const after = (params.afterFlags & flag) !== 0n;
		if (after && !before) {
			events.push({userId: params.userId, kind, type: 'granted', source: params.source, effectiveAt: now});
		} else if (before && !after) {
			events.push({userId: params.userId, kind, type: 'revoked', source: params.source, effectiveAt: now});
		} else if (after) {
			heldUnchanged.push({kind});
		}
	}
	await recordBadgeGrantEvents(events);
	await seedBadgeGrantBackfill(params.userId, heldUnchanged, now);
}

/** Records granted/revoked for custom badges that changed, seeds the rest held. */
export async function recordCustomBadgeChanges(params: {
	userId: UserID;
	beforeIds: ReadonlySet<bigint>;
	afterIds: ReadonlySet<bigint>;
	source: string;
	now?: Date;
}): Promise<void> {
	const now = params.now ?? new Date();
	const events: Array<BadgeGrantEventInput> = [];
	const heldUnchanged: Array<{kind: string; customBadgeId: string}> = [];
	for (const id of params.afterIds) {
		if (!params.beforeIds.has(id)) {
			events.push({
				userId: params.userId,
				kind: 'custom',
				customBadgeId: id.toString(),
				type: 'granted',
				source: params.source,
				effectiveAt: now,
			});
		} else {
			heldUnchanged.push({kind: 'custom', customBadgeId: id.toString()});
		}
	}
	for (const id of params.beforeIds) {
		if (!params.afterIds.has(id)) {
			events.push({
				userId: params.userId,
				kind: 'custom',
				customBadgeId: id.toString(),
				type: 'revoked',
				source: params.source,
				effectiveAt: now,
			});
		}
	}
	await recordBadgeGrantEvents(events);
	await seedBadgeGrantBackfill(params.userId, heldUnchanged, now);
}

/**
 * Current tenure per badge key from grant events: the start of the
 * latest granted/backfill run not ended by a revocation. Backfill
 * starts are lower bounds ("desde al menos"), never grant dates.
 */
export function deriveBadgeTenure(
	events: ReadonlyArray<Pick<BadgeGrantEventRow, 'kind' | 'custom_badge_id' | 'type' | 'effective_at'>>,
): Map<string, BadgeTenure> {
	const sorted = [...events].sort((a, b) => a.effective_at.getTime() - b.effective_at.getTime());
	const tenure = new Map<string, BadgeTenure>();
	for (const event of sorted) {
		const key = eventKey(event.kind, event.custom_badge_id);
		if (event.type === 'revoked') {
			tenure.delete(key);
		} else if (!tenure.has(key)) {
			tenure.set(key, {since: event.effective_at, lowerBound: event.type === 'backfill'});
		}
	}
	return tenure;
}

/** Fail-open: a registry read failure means no dates, never a broken profile. */
export async function loadBadgeTenure(userId: UserID): Promise<Map<string, BadgeTenure>> {
	try {
		return deriveBadgeTenure(await listBadgeGrantEvents(userId));
	} catch (error) {
		Logger.warn({error, userId: userId.toString()}, 'Failed to load badge tenure');
		return new Map();
	}
}
