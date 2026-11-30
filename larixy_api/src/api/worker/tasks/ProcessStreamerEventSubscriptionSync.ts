// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	logStreamerSubscriptionSyncResult,
	StreamerEventSubscriptionService,
} from '@app/api/streamer/events/StreamerEventSubscriptionService';
import {getWorkerDependencies} from '@app/api/worker/WorkerContext';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

/**
 * Keeps the Twitch EventSub and Kick webhook subscriptions in step with the
 * channels the streamer experiment guilds watch. A platform whose
 * credentials are not in the integrations config is skipped silently, so
 * this task is inert until Lyxtem configures each platform.
 */
const processStreamerEventSubscriptionSync: WorkerTaskHandler = async (_payload, helpers) => {
	helpers.logger.debug('Processing streamer event subscription sync task');
	const {instanceConfigRepository} = getWorkerDependencies();
	const service = new StreamerEventSubscriptionService(instanceConfigRepository);
	try {
		const result = await service.syncAll();
		logStreamerSubscriptionSyncResult(result);
	} catch (error) {
		// A platform outage must not fail the task loop: the polling sweep
		// keeps covering every channel, and the next sync retries.
		helpers.logger.error({error}, 'Streamer event subscription sync failed');
	}
};

export default processStreamerEventSubscriptionSync;
