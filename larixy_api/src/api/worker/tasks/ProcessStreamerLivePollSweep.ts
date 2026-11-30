// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ChannelRepository} from '@app/api/channel/ChannelRepository';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import type {GuildStreamerConfigRow, StreamerLinkUdt} from '@app/api/database/types/StreamerTypes';
import type {GuildRepository} from '@app/api/guild/repositories/GuildRepository';
import type {InstanceConfigRepository} from '@app/api/instance/InstanceConfigRepository';
import {Logger} from '@app/api/Logger';
import {createRequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import {StreamerConfigRepository} from '@app/api/streamer/StreamerConfigRepository';
import {
	StreamerLiveSessionService,
	type StreamerSessionContext,
} from '@app/api/streamer/StreamerLiveSessionService';
import {KickStreamerClient} from '@app/api/streamer/platforms/KickStreamerClient';
import {
	StreamerPlatformError,
	type StreamerLiveStatus,
	type StreamerPlatformClient,
} from '@app/api/streamer/platforms/StreamerPlatformClient';
import {TikTokStreamerClient} from '@app/api/streamer/platforms/TikTokStreamerClient';
import {TwitchStreamerClient} from '@app/api/streamer/platforms/TwitchStreamerClient';
import {YoutubeStreamerClient} from '@app/api/streamer/platforms/YoutubeStreamerClient';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {getWorkerDependencies} from '@app/api/worker/WorkerContext';
import {
	streamerModeGuildActive,
	type StreamerModeConfig,
} from '@larixy/schema/src/domains/admin/StreamerModeSchemas';
import {
	StreamerPlatformSchema,
	type StreamerPlatform,
} from '@larixy/schema/src/domains/guild/GuildStreamerSchemas';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

const PAGE_SIZE = 100;

interface SweepDeps {
	configRepository: StreamerConfigRepository;
	instanceConfigRepository: InstanceConfigRepository;
	channelRepository: ChannelRepository;
	guildRepository: GuildRepository;
	channelService: ChannelService;
	userRepository: UserRepository;
}

interface SweepResult {
	configs: number;
	checked: number;
	alerts: number;
	resumed: number;
	closed: number;
	failed: number;
}

function createPlatformClient(
	instanceConfigRepository: InstanceConfigRepository,
	platform: StreamerPlatform,
): StreamerPlatformClient {
	const credentials = async (
		target: 'twitch' | 'kick',
	): Promise<{clientId: string | null; clientSecret: string | null}> => {
		const {streamer} = await instanceConfigRepository.getInstanceIntegrationsConfig();
		return target === 'twitch'
			? {clientId: streamer.twitch_client_id, clientSecret: streamer.twitch_client_secret}
			: {clientId: streamer.kick_client_id, clientSecret: streamer.kick_client_secret};
	};
	switch (platform) {
		case 'twitch':
			return new TwitchStreamerClient(() => credentials('twitch'));
		case 'kick':
			return new KickStreamerClient(() => credentials('kick'));
		case 'youtube':
			return new YoutubeStreamerClient();
		case 'tiktok':
			return new TikTokStreamerClient();
	}
}

async function processLink(params: {
	deps: SweepDeps;
	sessions: StreamerLiveSessionService;
	config: GuildStreamerConfigRow;
	link: StreamerLinkUdt;
	context: StreamerSessionContext;
	result: SweepResult;
}): Promise<void> {
	const {deps, sessions, config, link, context, result} = params;
	const platform = StreamerPlatformSchema.parse(link.platform);
	const client = createPlatformClient(deps.instanceConfigRepository, platform);
	let status: StreamerLiveStatus;
	try {
		status = await client.getLiveStatus(link.platform_channel_id, link.platform_login);
	} catch (error) {
		if (error instanceof StreamerPlatformError) {
			Logger.debug(
				{guildId: config.guild_id.toString(), platform, kind: error.kind},
				'Streamer platform check skipped',
			);
		} else {
			Logger.warn({guildId: config.guild_id.toString(), platform, error}, 'Streamer platform check failed');
		}
		result.failed += 1;
		return;
	}
	// Polling observations go through the same session state machine the
	// webhook receivers feed, so a session opens and closes exactly once
	// regardless of which source notices first.
	const outcome = await sessions.observeLiveStatus({config, link, status, context});
	if (outcome === 'alerted') result.alerts += 1;
	if (outcome === 'resumed') result.resumed += 1;
	if (outcome === 'closed') result.closed += 1;
}

async function processConfig(params: {
	deps: SweepDeps;
	sessions: StreamerLiveSessionService;
	experiment: StreamerModeConfig;
	config: GuildStreamerConfigRow;
	context: StreamerSessionContext;
	result: SweepResult;
}): Promise<void> {
	const {deps, sessions, experiment, config, context, result} = params;
	if (!config.enabled || config.status !== 'active') return;
	if (!streamerModeGuildActive(experiment, config.guild_id.toString())) return;
	for (const link of config.links) {
		result.checked += 1;
		try {
			await processLink({deps, sessions, config, link, context, result});
		} catch (error) {
			Logger.error(
				{guildId: config.guild_id.toString(), platform: link.platform, error},
				'Unhandled error processing streamer link in live poll sweep',
			);
			result.failed += 1;
		}
	}
}

async function processStreamerLivePollSweepCore(deps: SweepDeps): Promise<SweepResult> {
	const result: SweepResult = {configs: 0, checked: 0, alerts: 0, resumed: 0, closed: 0, failed: 0};
	const experiment = await deps.instanceConfigRepository.getStreamerModeConfig();
	if (!experiment.enabled) {
		Logger.debug('Skipping streamer live poll sweep because the experiment is disabled');
		return result;
	}
	Logger.debug('Starting streamer live poll sweep');
	const sessions = new StreamerLiveSessionService(deps);
	const systemUser = await deps.userRepository.findUniqueAssert(SYSTEM_USER_ID);
	const requestCache = createRequestCache();
	const context: StreamerSessionContext = {systemUser, requestCache};
	try {
		let pageState: string | null = null;
		do {
			const page = await deps.configRepository.listConfigsPage(PAGE_SIZE, pageState);
			pageState = page.pageState;
			for (const config of page.rows) {
				result.configs += 1;
				try {
					await processConfig({deps, sessions, experiment, config, context, result});
				} catch (error) {
					Logger.error(
						{error, guildId: config.guild_id},
						'Unhandled error processing streamer config in live poll sweep',
					);
					result.failed += 1;
				}
			}
		} while (pageState);
	} finally {
		requestCache.clear();
	}
	Logger.info(
		{
			configs: result.configs,
			checked: result.checked,
			alerts: result.alerts,
			resumed: result.resumed,
			closed: result.closed,
			failed: result.failed,
		},
		'Completed streamer live poll sweep',
	);
	return result;
}

const processStreamerLivePollSweep: WorkerTaskHandler = async (_payload, helpers) => {
	helpers.logger.debug('Processing streamer live poll sweep task');
	const {instanceConfigRepository, channelRepository, guildRepository, channelService, userRepository} =
		getWorkerDependencies();
	await processStreamerLivePollSweepCore({
		configRepository: new StreamerConfigRepository(),
		instanceConfigRepository,
		channelRepository,
		guildRepository,
		channelService,
		userRepository,
	});
};

export default processStreamerLivePollSweep;
