// SPDX-License-Identifier: AGPL-3.0-or-later

import {Config} from '@app/api/Config';
import type {InstanceConfigRepository} from '@app/api/instance/InstanceConfigRepository';
import {Logger} from '@app/api/Logger';
import {StreamerConfigRepository} from '@app/api/streamer/StreamerConfigRepository';
import {KickStreamerClient} from '@app/api/streamer/platforms/KickStreamerClient';
import {
	TwitchStreamerClient,
	type TwitchEventSubSubscriptionType,
} from '@app/api/streamer/platforms/TwitchStreamerClient';
import {trimTrailingSlash} from '@app/api/utils/UrlUtils';
import {streamerModeGuildActive} from '@larixy/schema/src/domains/admin/StreamerModeSchemas';

const PAGE_SIZE = 100;

const TWITCH_SUBSCRIPTION_TYPES: Array<TwitchEventSubSubscriptionType> = ['stream.online', 'stream.offline'];

export interface StreamerPlatformSyncResult {
	configured: boolean;
	desiredChannels: number;
	created: number;
	deleted: number;
	kept: number;
}

const NOT_CONFIGURED: StreamerPlatformSyncResult = {
	configured: false,
	desiredChannels: 0,
	created: 0,
	deleted: 0,
	kept: 0,
};

/**
 * Reconciles the platform event subscriptions with the set of channels the
 * experiment guilds actually watch. It runs periodically from the worker
 * (and is the only place subscriptions are created): a platform activates
 * by itself as soon as its credentials exist in the integrations config —
 * Twitch also needs the EventSub secret — and subscriptions for channels
 * nobody watches any more are removed again. The polling sweep keeps
 * running regardless; events are an accelerator, never the only path.
 */
export class StreamerEventSubscriptionService {
	private readonly configRepository = new StreamerConfigRepository();

	constructor(private readonly instanceConfigRepository: InstanceConfigRepository) {}

	async syncAll(): Promise<{twitch: StreamerPlatformSyncResult; kick: StreamerPlatformSyncResult}> {
		const experiment = await this.instanceConfigRepository.getStreamerModeConfig();
		if (!experiment.enabled) {
			return {twitch: NOT_CONFIGURED, kick: NOT_CONFIGURED};
		}
		const desired = await this.collectDesiredChannels();
		const twitch = await this.syncTwitch(desired.twitch);
		const kick = await this.syncKick(desired.kick);
		return {twitch, kick};
	}

	private async collectDesiredChannels(): Promise<{twitch: Set<string>; kick: Set<string>}> {
		const experiment = await this.instanceConfigRepository.getStreamerModeConfig();
		const twitch = new Set<string>();
		const kick = new Set<string>();
		let pageState: string | null = null;
		do {
			const page = await this.configRepository.listConfigsPage(PAGE_SIZE, pageState);
			pageState = page.pageState;
			for (const config of page.rows) {
				if (!config.enabled || config.status !== 'active') continue;
				if (!streamerModeGuildActive(experiment, config.guild_id.toString())) continue;
				for (const link of config.links) {
					if (link.platform === 'twitch') twitch.add(link.platform_channel_id);
					if (link.platform === 'kick') kick.add(link.platform_channel_id);
				}
			}
		} while (pageState);
		return {twitch, kick};
	}

	private async syncTwitch(desired: Set<string>): Promise<StreamerPlatformSyncResult> {
		const {streamer} = await this.instanceConfigRepository.getInstanceIntegrationsConfig();
		if (!streamer.twitch_client_id || !streamer.twitch_client_secret || !streamer.twitch_eventsub_secret) {
			return NOT_CONFIGURED;
		}
		const secret = streamer.twitch_eventsub_secret;
		const result: StreamerPlatformSyncResult = {
			configured: true,
			desiredChannels: desired.size,
			created: 0,
			deleted: 0,
			kept: 0,
		};
		const callback = `${trimTrailingSlash(Config.endpoints.apiClient)}/webhooks/streamer/twitch`;
		const client = new TwitchStreamerClient(async () => ({
			clientId: streamer.twitch_client_id,
			clientSecret: streamer.twitch_client_secret,
		}));
		const existing = (await client.listEventSubSubscriptions()).filter(
			(subscription) =>
				subscription.transport.method === 'webhook' &&
				subscription.transport.callback === callback &&
				(TWITCH_SUBSCRIPTION_TYPES as Array<string>).includes(subscription.type),
		);
		const desiredKeys = new Set<string>();
		for (const channelId of desired) {
			for (const type of TWITCH_SUBSCRIPTION_TYPES) {
				desiredKeys.add(`${type}:${channelId}`);
			}
		}
		const seenKeys = new Set<string>();
		for (const subscription of existing) {
			const key = `${subscription.type}:${subscription.condition.broadcaster_user_id ?? ''}`;
			if (!desiredKeys.has(key) || seenKeys.has(key)) {
				await client.deleteEventSubSubscription(subscription.id);
				result.deleted += 1;
				continue;
			}
			seenKeys.add(key);
			if (subscription.status === 'enabled' || subscription.status === 'webhook_callback_verification_pending') {
				result.kept += 1;
				continue;
			}
			// A subscription Twitch gave up on (verification failed, too many
			// notification failures, authorization revoked): replace it.
			await client.deleteEventSubSubscription(subscription.id);
			result.deleted += 1;
			seenKeys.delete(key);
		}
		for (const channelId of desired) {
			for (const type of TWITCH_SUBSCRIPTION_TYPES) {
				const key = `${type}:${channelId}`;
				if (seenKeys.has(key)) continue;
				await client.createEventSubSubscription({type, broadcasterUserId: channelId, callback, secret});
				result.created += 1;
			}
		}
		return result;
	}

	private async syncKick(desired: Set<string>): Promise<StreamerPlatformSyncResult> {
		const {streamer} = await this.instanceConfigRepository.getInstanceIntegrationsConfig();
		if (!streamer.kick_client_id || !streamer.kick_client_secret) {
			return NOT_CONFIGURED;
		}
		const result: StreamerPlatformSyncResult = {
			configured: true,
			desiredChannels: desired.size,
			created: 0,
			deleted: 0,
			kept: 0,
		};
		const client = new KickStreamerClient(async () => ({
			clientId: streamer.kick_client_id,
			clientSecret: streamer.kick_client_secret,
		}));
		// Kick delivers to the webhook URL configured on the app itself, so
		// every livestream.status.updated subscription of this app is ours.
		const existing = (await client.listEventSubscriptions()).filter(
			(subscription) => subscription.event === 'livestream.status.updated' && subscription.method === 'webhook',
		);
		const seenChannels = new Set<string>();
		for (const subscription of existing) {
			const channelId = String(subscription.broadcaster_user_id);
			if (!desired.has(channelId) || seenChannels.has(channelId)) {
				await client.deleteEventSubscription(subscription.id);
				result.deleted += 1;
				continue;
			}
			seenChannels.add(channelId);
			result.kept += 1;
		}
		for (const channelId of desired) {
			if (seenChannels.has(channelId)) continue;
			await client.createLivestreamStatusSubscription(channelId);
			result.created += 1;
		}
		return result;
	}
}

export function logStreamerSubscriptionSyncResult(result: {
	twitch: StreamerPlatformSyncResult;
	kick: StreamerPlatformSyncResult;
}): void {
	for (const [platform, platformResult] of Object.entries(result) as Array<
		['twitch' | 'kick', StreamerPlatformSyncResult]
	>) {
		if (!platformResult.configured) continue;
		Logger.info(
			{
				platform,
				desiredChannels: platformResult.desiredChannels,
				created: platformResult.created,
				deleted: platformResult.deleted,
				kept: platformResult.kept,
			},
			'Streamer event subscription sync completed',
		);
	}
}
