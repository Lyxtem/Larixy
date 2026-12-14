// SPDX-License-Identifier: AGPL-3.0-or-later

import {Config} from '@app/api/Config';
import {getInstanceStatsService} from '@app/api/instance/InstanceStatsService';
import {Logger} from '@app/api/Logger';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

/**
 * Takes the hourly public instance stats snapshot. Only runs while the
 * operator has turned public stats on; the first run also backfills the
 * reconstructed daily history from snowflake creation times.
 */
const snapshotInstanceStats: WorkerTaskHandler = async (_payload, helpers) => {
	if (!Config.publicStats?.enabled) {
		helpers.logger.debug('Public instance stats are off, skipping snapshot');
		return;
	}
	const snapshot = await getInstanceStatsService().takeSnapshot();
	Logger.info({users: snapshot.users, guilds: snapshot.guilds}, 'Completed instance stats snapshot task');
};

export default snapshotInstanceStats;
