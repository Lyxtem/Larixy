// SPDX-License-Identifier: AGPL-3.0-or-later

import {BoostRepository} from '@app/api/boost/BoostRepository';
import {BoostService} from '@app/api/boost/BoostService';
import {Logger} from '@app/api/Logger';
import {getInviteRepository} from '@app/api/middleware/ServiceSingletons';
import {getWorkerDependencies} from '@app/api/worker/WorkerContext';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

/**
 * Hourly boost safety net: expires extra slots whose paid period
 * ended, included slots whose Premium lapsed, and vanity graces that
 * ran out. Webhooks and move events are the primary path; this catches
 * whatever they missed.
 */
const processBoostSweep: WorkerTaskHandler = async (_payload, helpers) => {
	helpers.logger.debug('Processing boost sweep task');
	const {userRepository, guildRepository, gatewayService, workerService, snowflakeService, userCacheService} =
		getWorkerDependencies();
	const boostService = new BoostService({
		boostRepository: new BoostRepository(),
		guildRepository,
		inviteRepository: getInviteRepository(),
		gatewayService,
		userRepository,
		generateSlotId: async () => (await snowflakeService.generate()).toString(),
		workerService,
		userCacheService,
	});
	const result = await boostService.sweep();
	Logger.info(result, 'Completed boost sweep');
};

export default processBoostSweep;
