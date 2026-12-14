// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	aggregateDailyHistory,
	buildReconstructedSnapshots,
	type InstanceStatsSnapshot,
	isCountableUser,
} from '@app/api/instance/InstanceStatsCounting';
import type {User} from '@app/api/models/User';
import {UserFlags} from '@larixy/constants/src/UserConstants';
import {describe, expect, it} from 'vitest';

function countableUser(overrides: Partial<User> = {}): User {
	return {
		id: 1572714850054832128n,
		isBot: false,
		isSystem: false,
		flags: 0n,
		pendingDeletionAt: null,
		deletionStartedAt: null,
		traits: new Set<string>(),
		...overrides,
	} as unknown as User;
}

describe('isCountableUser', () => {
	it('counts a regular human account', () => {
		expect(isCountableUser(countableUser())).toBe(true);
		expect(isCountableUser(countableUser({flags: UserFlags.STAFF | UserFlags.VERIFIED}))).toBe(true);
	});

	it('excludes bots and system accounts', () => {
		expect(isCountableUser(countableUser({isBot: true}))).toBe(false);
		expect(isCountableUser(countableUser({isSystem: true}))).toBe(false);
		expect(isCountableUser(countableUser({id: 1n as User['id']}))).toBe(false);
	});

	it('excludes deleted, self-deleted and reviewer accounts', () => {
		expect(isCountableUser(countableUser({flags: UserFlags.DELETED}))).toBe(false);
		expect(isCountableUser(countableUser({flags: UserFlags.SELF_DELETED}))).toBe(false);
		expect(isCountableUser(countableUser({flags: UserFlags.APP_STORE_REVIEWER}))).toBe(false);
	});

	it('excludes accounts on their way out and unapproved registrations', () => {
		expect(isCountableUser(countableUser({pendingDeletionAt: new Date()}))).toBe(false);
		expect(isCountableUser(countableUser({deletionStartedAt: new Date()}))).toBe(false);
		expect(isCountableUser(countableUser({traits: new Set(['registration_pending_approval'])}))).toBe(false);
		expect(isCountableUser(countableUser({traits: new Set(['registration_rejected'])}))).toBe(false);
	});
});

describe('buildReconstructedSnapshots', () => {
	it('builds cumulative daily totals up to the day before the limit', () => {
		const snapshots = buildReconstructedSnapshots(
			[new Date('2026-12-10T08:00:00Z'), new Date('2026-12-10T23:00:00Z'), new Date('2026-12-12T01:00:00Z')],
			[new Date('2026-12-11T12:00:00Z')],
			new Date('2026-12-13T00:00:00Z'),
		);
		expect(snapshots).toEqual([
			{snapshotAt: new Date('2026-12-10T00:00:00Z'), users: 2, guilds: 0, reconstructed: true},
			{snapshotAt: new Date('2026-12-11T00:00:00Z'), users: 2, guilds: 1, reconstructed: true},
			{snapshotAt: new Date('2026-12-12T00:00:00Z'), users: 3, guilds: 1, reconstructed: true},
		]);
	});

	it('returns nothing when there is no complete day to rebuild', () => {
		expect(buildReconstructedSnapshots([new Date('2026-12-13T01:00:00Z')], [], new Date('2026-12-13T00:00:00Z'))).toEqual(
			[],
		);
		expect(buildReconstructedSnapshots([], [], new Date('2026-12-13T00:00:00Z'))).toEqual([]);
	});
});

describe('aggregateDailyHistory', () => {
	const now = new Date('2026-12-13T22:00:00Z');
	const snapshot = (iso: string, users: number, guilds: number, reconstructed = false): InstanceStatsSnapshot => ({
		snapshotAt: new Date(iso),
		users,
		guilds,
		reconstructed,
	});

	it('keeps one point per day, the latest snapshot of the day', () => {
		const points = aggregateDailyHistory(
			[
				snapshot('2026-12-12T01:00:00Z', 10, 2),
				snapshot('2026-12-12T23:00:00Z', 12, 3),
				snapshot('2026-12-13T05:00:00Z', 13, 3),
			],
			'month',
			now,
		);
		expect(points).toEqual([
			{date: '2026-12-12', users: 12, guilds: 3, reconstructed: false},
			{date: '2026-12-13', users: 13, guilds: 3, reconstructed: false},
		]);
	});

	it('prefers a real snapshot over a reconstructed one for the same day', () => {
		const points = aggregateDailyHistory(
			[snapshot('2026-12-12T00:00:00Z', 99, 9, true), snapshot('2026-12-12T06:00:00Z', 12, 3)],
			'month',
			now,
		);
		expect(points).toEqual([{date: '2026-12-12', users: 12, guilds: 3, reconstructed: false}]);
	});

	it('marks reconstructed days and carries totals over missing days', () => {
		const points = aggregateDailyHistory(
			[snapshot('2026-12-10T00:00:00Z', 5, 1, true), snapshot('2026-12-13T05:00:00Z', 8, 2)],
			'day',
			now,
		);
		expect(points).toEqual([
			{date: '2026-12-10', users: 5, guilds: 1, reconstructed: true},
			{date: '2026-12-11', users: 5, guilds: 1, reconstructed: true},
			{date: '2026-12-12', users: 5, guilds: 1, reconstructed: true},
			{date: '2026-12-13', users: 8, guilds: 2, reconstructed: false},
		]);
	});

	it('limits the window by range and carries the total into it', () => {
		const snapshots = [
			snapshot('2026-11-01T00:00:00Z', 5, 1, true),
			snapshot('2026-12-01T00:00:00Z', 7, 2, true),
			snapshot('2026-12-13T05:00:00Z', 8, 2),
		];
		expect(aggregateDailyHistory(snapshots, 'day', now)[0]).toEqual({
			date: '2026-12-07',
			users: 7,
			guilds: 2,
			reconstructed: true,
		});
		expect(aggregateDailyHistory(snapshots, 'all', now)).toHaveLength(43);
		expect(aggregateDailyHistory([], 'month', now)).toEqual([]);
	});
});
