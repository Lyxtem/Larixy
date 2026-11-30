// SPDX-License-Identifier: AGPL-3.0-or-later

import {Logger} from '@app/api/Logger';
import {createApplicationID} from '@app/api/BrandedTypes';
import {ApplicationAnalyticsRepository} from '@app/api/oauth/repositories/ApplicationAnalyticsRepository';
import {startOfUtcDay} from '@app/api/oauth/ApplicationAnalyticsService';
import {getWorkerDependencies} from '@app/api/worker/WorkerContext';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

const BATCH_SIZE = 100;

/**
 * Takes the daily guild/user count snapshot for every application, so the
 * developer portal analytics chart has real history. Idempotent per day:
 * re-running on the same day overwrites that day's snapshot.
 */
const snapshotApplicationGuildCounts: WorkerTaskHandler = async (_payload, helpers) => {
	helpers.logger.debug('Processing application guild count snapshot task');
	const deps = getWorkerDependencies();
	const analyticsRepository = new ApplicationAnalyticsRepository();
	const snapshotDay = startOfUtcDay(new Date());
	let processed = 0;
	let pageState: string | null = null;
	do {
		const page = await deps.userRepository.scanAllUsersPage(BATCH_SIZE, pageState);
		pageState = page.pageState;
		for (const user of page.users) {
			if (!user.isBot) {
				continue;
			}
			try {
				const applicationId = createApplicationID(BigInt(user.id));
				const application = await deps.applicationRepository.getApplication(applicationId);
				if (!application || application.botUserId === null) {
					continue;
				}
				const guildIds = await deps.userRepository.getUserGuildIds(user.id);
				let userCount = 0;
				for (const guildId of guildIds) {
					const guild = await deps.guildRepository.findUnique(guildId);
					if (guild) {
						userCount += guild.memberCount;
					}
				}
				await analyticsRepository.upsertSnapshot({
					application_id: applicationId,
					snapshot_day: snapshotDay,
					guild_count: guildIds.length,
					user_count: userCount,
				});
				processed += 1;
			} catch (error) {
				Logger.error(
					{error, userId: user.id.toString()},
					'Failed to snapshot guild counts for application',
				);
			}
		}
	} while (pageState);
	Logger.info({processed}, 'Completed application guild count snapshot task');
};

export default snapshotApplicationGuildCounts;
