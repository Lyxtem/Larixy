// SPDX-License-Identifier: AGPL-3.0-or-later

import type {User} from '@app/api/models/User';
import {DELETED_USER_ID, UserFlags} from '@larixy/constants/src/UserConstants';

export interface InstanceStatsSnapshot {
	snapshotAt: Date;
	users: number;
	guilds: number;
	reconstructed: boolean;
}

export interface InstanceStatsHistoryPoint {
	date: string;
	users: number;
	guilds: number;
	reconstructed: boolean;
}

export type InstanceStatsHistoryRange = 'day' | 'month' | 'year' | 'all';

const DAY_MS = 86_400_000;

const RANGE_DAYS: Record<InstanceStatsHistoryRange, number> = {
	day: 7,
	month: 30,
	year: 365,
	all: Number.POSITIVE_INFINITY,
};

const EXCLUDED_USER_FLAGS = UserFlags.DELETED | UserFlags.SELF_DELETED | UserFlags.APP_STORE_REVIEWER;

const EXCLUDED_USER_TRAITS = ['registration_pending_approval', 'registration_rejected'];

/**
 * A user counts towards the public instance total only when it is a real,
 * live human account: not a bot, not a system account (which also covers the
 * deleted-user placeholder), not deleted or on its way out, not an app-store
 * reviewer account, and not still waiting for registration approval.
 */
export function isCountableUser(
	user: Pick<User, 'id' | 'isBot' | 'isSystem' | 'flags' | 'pendingDeletionAt' | 'deletionStartedAt' | 'traits'>,
): boolean {
	if (user.isBot || user.isSystem) {
		return false;
	}
	if (BigInt(user.id) <= DELETED_USER_ID) {
		return false;
	}
	if ((user.flags & EXCLUDED_USER_FLAGS) !== 0n) {
		return false;
	}
	if (user.pendingDeletionAt !== null || user.deletionStartedAt !== null) {
		return false;
	}
	return !EXCLUDED_USER_TRAITS.some((trait) => user.traits.has(trait));
}

export function startOfUtcDay(date: Date): Date {
	return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function startOfUtcHour(date: Date): Date {
	return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours()));
}

function utcDayKey(date: Date): string {
	return startOfUtcDay(date).toISOString().slice(0, 10);
}

/**
 * Rebuilds one snapshot per complete UTC day from account and guild creation
 * times (decoded from their snowflakes by the caller). The snapshot for a day
 * is stamped at the start of that day and holds the cumulative total at the
 * end of it, and is marked reconstructed so the public history can say so.
 * Days on or after `beforeDay` are left to real snapshots.
 */
export function buildReconstructedSnapshots(
	userCreatedAts: ReadonlyArray<Date>,
	guildCreatedAts: ReadonlyArray<Date>,
	beforeDay: Date,
): Array<InstanceStatsSnapshot> {
	const limit = startOfUtcDay(beforeDay).getTime();
	const creations = [...userCreatedAts, ...guildCreatedAts]
		.map((date) => startOfUtcDay(date).getTime())
		.filter((day) => day < limit);
	if (creations.length === 0) {
		return [];
	}
	const firstDay = Math.min(...creations);
	const usersByDay = new Map<number, number>();
	for (const date of userCreatedAts) {
		const day = startOfUtcDay(date).getTime();
		if (day < limit) {
			usersByDay.set(day, (usersByDay.get(day) ?? 0) + 1);
		}
	}
	const guildsByDay = new Map<number, number>();
	for (const date of guildCreatedAts) {
		const day = startOfUtcDay(date).getTime();
		if (day < limit) {
			guildsByDay.set(day, (guildsByDay.get(day) ?? 0) + 1);
		}
	}
	const snapshots: Array<InstanceStatsSnapshot> = [];
	let users = 0;
	let guilds = 0;
	for (let day = firstDay; day < limit; day += DAY_MS) {
		users += usersByDay.get(day) ?? 0;
		guilds += guildsByDay.get(day) ?? 0;
		snapshots.push({snapshotAt: new Date(day), users, guilds, reconstructed: true});
	}
	return snapshots;
}

/**
 * Aggregates snapshots to one public point per UTC day. Hourly snapshots are
 * never exposed as they are: with few users they would show when someone
 * registered. A real snapshot wins over a reconstructed one for the same day,
 * otherwise the latest snapshot of the day wins. Missing days inside the
 * window carry the previous total forward so the curve has no holes.
 */
export function aggregateDailyHistory(
	snapshots: ReadonlyArray<InstanceStatsSnapshot>,
	range: InstanceStatsHistoryRange,
	now: Date,
): Array<InstanceStatsHistoryPoint> {
	const byDay = new Map<string, InstanceStatsSnapshot>();
	for (const snapshot of snapshots) {
		const day = utcDayKey(snapshot.snapshotAt);
		const current = byDay.get(day);
		if (
			current === undefined ||
			(current.reconstructed && !snapshot.reconstructed) ||
			(current.reconstructed === snapshot.reconstructed &&
				snapshot.snapshotAt.getTime() >= current.snapshotAt.getTime())
		) {
			byDay.set(day, snapshot);
		}
	}
	const days = [...byDay.keys()].sort();
	if (days.length === 0) {
		return [];
	}
	const windowDays = RANGE_DAYS[range];
	const today = startOfUtcDay(now).getTime();
	const windowStart = Number.isFinite(windowDays) ? today - (windowDays - 1) * DAY_MS : Number.NEGATIVE_INFINITY;
	const points: Array<InstanceStatsHistoryPoint> = [];
	let carried: InstanceStatsSnapshot | null = null;
	for (const day of days) {
		const snapshot = byDay.get(day)!;
		const dayTime = startOfUtcDay(snapshot.snapshotAt).getTime();
		if (dayTime < windowStart) {
			carried = snapshot;
			continue;
		}
		if (points.length === 0 && carried !== null && dayTime > windowStart) {
			points.push({
				date: utcDayKey(new Date(windowStart)),
				users: carried.users,
				guilds: carried.guilds,
				reconstructed: carried.reconstructed,
			});
		}
		const previous = points[points.length - 1];
		if (previous !== undefined) {
			const previousTime = Date.parse(`${previous.date}T00:00:00.000Z`);
			for (let fill = previousTime + DAY_MS; fill < dayTime; fill += DAY_MS) {
				points.push({
					date: utcDayKey(new Date(fill)),
					users: previous.users,
					guilds: previous.guilds,
					reconstructed: previous.reconstructed,
				});
			}
		}
		points.push({date: day, users: snapshot.users, guilds: snapshot.guilds, reconstructed: snapshot.reconstructed});
		carried = snapshot;
	}
	if (points.length === 0 && carried !== null) {
		points.push({
			date: utcDayKey(new Date(Math.max(windowStart, startOfUtcDay(carried.snapshotAt).getTime()))),
			users: carried.users,
			guilds: carried.guilds,
			reconstructed: carried.reconstructed,
		});
	}
	return points;
}
