// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ApiContext} from '@app/api/ApiContext';
import type {ApplicationID, UserID} from '@app/api/BrandedTypes';
import type {GuildRepository} from '@app/api/guild/repositories/GuildRepository';
import type {ApplicationService} from '@app/api/oauth/ApplicationService';
import type {ApplicationAnalyticsRepository} from '@app/api/oauth/repositories/ApplicationAnalyticsRepository';
import type {
	ApplicationAnalyticsPoint,
	ApplicationAnalyticsResponse,
} from '@larixy/schema/src/domains/oauth/OAuthSchemas';

const DAY_MS = 24 * 60 * 60 * 1000;

interface ApplicationAnalyticsServiceDeps {
	applicationService: ApplicationService;
	analyticsRepository: ApplicationAnalyticsRepository;
	guildRepository: GuildRepository;
}

export function startOfUtcDay(date: Date): Date {
	return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function toPoint(snapshotDay: Date, guildCount: number, userCount: number): ApplicationAnalyticsPoint {
	return {
		date: snapshotDay.toISOString().slice(0, 10),
		guild_count: guildCount,
		user_count: userCount,
	};
}

export class ApplicationAnalyticsService {
	constructor(
		private readonly apiContext: ApiContext,
		private readonly deps: ApplicationAnalyticsServiceDeps,
	) {}

	async computeCounts(botUserId: UserID): Promise<{guildCount: number; userCount: number}> {
		const guildIds = await this.apiContext.services.users.getUserGuildIds(botUserId);
		let userCount = 0;
		for (const guildId of guildIds) {
			const guild = await this.deps.guildRepository.findUnique(guildId);
			if (guild) {
				userCount += guild.memberCount;
			}
		}
		return {guildCount: guildIds.length, userCount};
	}

	async getAnalytics(userId: UserID, applicationId: ApplicationID): Promise<ApplicationAnalyticsResponse> {
		const application = await this.deps.applicationService.verifyAccess(userId, applicationId, 'read');
		const live = application.botUserId
			? await this.computeCounts(application.botUserId)
			: {guildCount: 0, userCount: 0};
		const snapshots = await this.deps.analyticsRepository.listSnapshots(applicationId);
		const today = startOfUtcDay(new Date());
		const cutoff = today.getTime() - 29 * DAY_MS;
		const series = snapshots
			.filter((snapshot) => snapshot.snapshot_day.getTime() >= cutoff)
			.map((snapshot) => toPoint(snapshot.snapshot_day, snapshot.guild_count, snapshot.user_count));
		const todayPoint = toPoint(today, live.guildCount, live.userCount);
		if (series.length > 0 && series[series.length - 1]!.date === todayPoint.date) {
			series[series.length - 1] = todayPoint;
		} else {
			series.push(todayPoint);
		}
		const weekAgo = today.getTime() - 7 * DAY_MS;
		const baseline = [...snapshots].reverse().find((snapshot) => snapshot.snapshot_day.getTime() <= weekAgo);
		return {
			guild_count: live.guildCount,
			user_count: live.userCount,
			new_guilds_last_7_days: baseline ? live.guildCount - baseline.guild_count : null,
			series_30d: series,
		};
	}
}
