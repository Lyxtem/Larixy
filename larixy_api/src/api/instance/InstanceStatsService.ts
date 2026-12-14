// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID} from '@app/api/BrandedTypes';
import {
	aggregateDailyHistory,
	buildReconstructedSnapshots,
	type InstanceStatsHistoryPoint,
	type InstanceStatsHistoryRange,
	type InstanceStatsSnapshot,
	isCountableUser,
	startOfUtcDay,
	startOfUtcHour,
} from '@app/api/instance/InstanceStatsCounting';
import {InstanceStatsRepository} from '@app/api/instance/InstanceStatsRepository';
import {Logger} from '@app/api/Logger';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {extractTimestampBigInt} from '@larixy/snowflake/src/SnowflakeUtils';

const CACHE_TTL_MS = 5 * 60 * 1000;
const SNAPSHOT_FRESH_MS = 90 * 60 * 1000;
const SCAN_PAGE_SIZE = 500;

export interface InstanceStats {
	users: number;
	guilds: number;
	generatedAt: Date;
}

interface ScanResult {
	users: number;
	guilds: number;
	userCreatedAts: Array<Date>;
	guildCreatedAts: Array<Date>;
}

interface CacheEntry<T> {
	value: T;
	expiresAt: number;
}

export class InstanceStatsService {
	private readonly repository = new InstanceStatsRepository();
	private currentCache: CacheEntry<InstanceStats> | null = null;
	private readonly historyCache = new Map<InstanceStatsHistoryRange, CacheEntry<Array<InstanceStatsHistoryPoint>>>();
	private backfillChecked = false;

	async getCurrentStats(now = new Date()): Promise<InstanceStats> {
		if (this.currentCache !== null && this.currentCache.expiresAt > now.getTime()) {
			return this.currentCache.value;
		}
		const latest = await this.repository.latestSnapshot();
		let stats: InstanceStats;
		if (
			latest !== null &&
			!latest.reconstructed &&
			now.getTime() - latest.snapshotAt.getTime() < SNAPSHOT_FRESH_MS
		) {
			stats = {users: latest.users, guilds: latest.guilds, generatedAt: latest.snapshotAt};
		} else {
			const snapshot = await this.takeSnapshot(now);
			stats = {users: snapshot.users, guilds: snapshot.guilds, generatedAt: snapshot.snapshotAt};
		}
		this.currentCache = {value: stats, expiresAt: now.getTime() + CACHE_TTL_MS};
		return stats;
	}

	async getHistory(
		range: InstanceStatsHistoryRange,
		now = new Date(),
	): Promise<Array<InstanceStatsHistoryPoint>> {
		const cached = this.historyCache.get(range);
		if (cached !== undefined && cached.expiresAt > now.getTime()) {
			return cached.value;
		}
		let snapshots = await this.repository.listSnapshots();
		if (!this.backfillChecked && !snapshots.some((snapshot) => snapshot.reconstructed)) {
			await this.takeSnapshot(now);
			snapshots = await this.repository.listSnapshots();
		}
		const points = aggregateDailyHistory(snapshots, range, now);
		this.historyCache.set(range, {value: points, expiresAt: now.getTime() + CACHE_TTL_MS});
		return points;
	}

	/**
	 * Counts the instance now, stores the hourly snapshot, and backfills the
	 * reconstructed daily history once when it is still missing. Re-running it
	 * inside the same hour overwrites that hour's snapshot.
	 */
	async takeSnapshot(now = new Date()): Promise<InstanceStatsSnapshot> {
		const scan = await this.scan();
		const snapshot: InstanceStatsSnapshot = {
			snapshotAt: startOfUtcHour(now),
			users: scan.users,
			guilds: scan.guilds,
			reconstructed: false,
		};
		await this.repository.upsertSnapshot(snapshot);
		if (!this.backfillChecked) {
			this.backfillChecked = true;
			const existing = await this.repository.listSnapshots();
			if (!existing.some((row) => row.reconstructed)) {
				const firstReal = existing
					.filter((row) => !row.reconstructed)
					.sort((a, b) => a.snapshotAt.getTime() - b.snapshotAt.getTime())[0];
				const beforeDay =
					firstReal === undefined
						? startOfUtcDay(now)
						: new Date(Math.min(startOfUtcDay(now).getTime(), startOfUtcDay(firstReal.snapshotAt).getTime()));
				const reconstructed = buildReconstructedSnapshots(scan.userCreatedAts, scan.guildCreatedAts, beforeDay);
				if (reconstructed.length > 0) {
					await this.repository.upsertSnapshots(reconstructed);
					Logger.info({days: reconstructed.length}, 'Backfilled reconstructed instance stats history');
				}
			}
		}
		this.currentCache = null;
		this.historyCache.clear();
		return snapshot;
	}

	clearCacheForTesting(): void {
		this.currentCache = null;
		this.historyCache.clear();
		this.backfillChecked = false;
	}

	private async scan(): Promise<ScanResult> {
		const userCreatedAts: Array<Date> = [];
		let pageState: string | null = null;
		do {
			const page = await getUserRepository().scanAllUsersPage(SCAN_PAGE_SIZE, pageState);
			pageState = page.pageState;
			for (const user of page.users) {
				if (isCountableUser(user)) {
					userCreatedAts.push(new Date(extractTimestampBigInt(BigInt(user.id))));
				}
			}
		} while (pageState);

		const guildCreatedAts: Array<Date> = [];
		let lastGuildId: GuildID | undefined;
		for (;;) {
			const guilds = await getGuildRepository().listAllGuildsPaginated(SCAN_PAGE_SIZE, lastGuildId);
			if (guilds.length === 0) {
				break;
			}
			for (const guild of guilds) {
				guildCreatedAts.push(new Date(extractTimestampBigInt(BigInt(guild.id))));
			}
			const nextLastGuildId = guilds[guilds.length - 1]!.id;
			if (guilds.length < SCAN_PAGE_SIZE || nextLastGuildId === lastGuildId) {
				break;
			}
			lastGuildId = nextLastGuildId;
		}

		return {
			users: userCreatedAts.length,
			guilds: guildCreatedAts.length,
			userCreatedAts,
			guildCreatedAts,
		};
	}
}

let instanceStatsService: InstanceStatsService | null = null;

export function getInstanceStatsService(): InstanceStatsService {
	instanceStatsService ??= new InstanceStatsService();
	return instanceStatsService;
}
