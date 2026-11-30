// SPDX-License-Identifier: AGPL-3.0-or-later

import type {InstanceConfigRepository} from '@app/api/instance/InstanceConfigRepository';
import {Logger} from '@app/api/Logger';
import {
	StreamerLiveSessionService,
	type StreamerLiveSessionDeps,
} from '@app/api/streamer/StreamerLiveSessionService';
import {verifyKickWebhookDelivery} from '@app/api/streamer/events/KickWebhookSignature';
import {verifyTwitchEventSubSignature} from '@app/api/streamer/events/TwitchEventSubSignature';
import {KickStreamerClient} from '@app/api/streamer/platforms/KickStreamerClient';
import {
	offlineStreamerLiveStatus,
	type StreamerLiveStatus,
} from '@app/api/streamer/platforms/StreamerPlatformClient';
import {TwitchStreamerClient} from '@app/api/streamer/platforms/TwitchStreamerClient';

export interface StreamerWebhookResult {
	status: number;
	body: string;
	contentType: 'application/json' | 'text/plain';
}

const RECEIVED: StreamerWebhookResult = {status: 200, body: '{"received":true}', contentType: 'application/json'};
const NOT_FOUND: StreamerWebhookResult = {status: 404, body: '{"received":false}', contentType: 'application/json'};
const BAD_REQUEST: StreamerWebhookResult = {status: 400, body: '{"received":false}', contentType: 'application/json'};
const FORBIDDEN: StreamerWebhookResult = {status: 403, body: '{"received":false}', contentType: 'application/json'};

const SEEN_MESSAGE_TTL_MS = 15 * 60 * 1000;
const SEEN_MESSAGE_MAX_ENTRIES = 1000;

/**
 * In-memory delivery dedupe. Twitch and Kick both retry deliveries, and a
 * replayed message id must not be processed twice. This is only a cheap
 * first line: the session state machine in the KV is idempotent on its own
 * (an online observation for a live session changes nothing, an offline one
 * just re-records the offline sighting), so a restart of the API inside the
 * TTL window cannot produce a duplicate alert.
 */
class SeenMessageIds {
	private readonly entries = new Map<string, number>();

	/** Returns true when the id was already seen (and records it otherwise). */
	checkAndRecord(id: string, nowMs: number): boolean {
		for (const [key, seenAt] of this.entries) {
			if (nowMs - seenAt > SEEN_MESSAGE_TTL_MS) this.entries.delete(key);
		}
		if (this.entries.has(id)) return true;
		if (this.entries.size >= SEEN_MESSAGE_MAX_ENTRIES) {
			const oldest = this.entries.keys().next().value;
			if (oldest !== undefined) this.entries.delete(oldest);
		}
		this.entries.set(id, nowMs);
		return false;
	}
}

interface TwitchEventSubPayload {
	subscription?: {
		type?: string;
		status?: string;
		condition?: {broadcaster_user_id?: string};
	};
	event?: {
		broadcaster_user_id?: string;
		broadcaster_user_login?: string;
		started_at?: string;
	};
	challenge?: string;
}

interface KickLivestreamStatusPayload {
	broadcaster?: {user_id?: number; username?: string};
	is_live?: boolean;
	title?: string;
	started_at?: string;
	ended_at?: string | null;
}

/**
 * Receivers for the streamer mode platform webhooks (v2 instant events).
 * Every verified delivery is translated into a live-status observation and
 * fed to the same session state machine the polling sweep uses, so events
 * and polling coexist without duplicate alerts. When the experiment is off
 * the endpoints answer as if they did not exist, like the rest of the
 * streamer surface.
 */
export class StreamerWebhookService {
	private readonly sessions: StreamerLiveSessionService;
	private readonly seenTwitchMessageIds = new SeenMessageIds();
	private readonly seenKickMessageIds = new SeenMessageIds();

	constructor(private readonly deps: StreamerLiveSessionDeps & {instanceConfigRepository: InstanceConfigRepository}) {
		this.sessions = new StreamerLiveSessionService(deps);
	}

	async handleTwitchEventSub(params: {
		messageId: string | null;
		messageType: string | null;
		timestamp: string | null;
		signature: string | null;
		rawBody: string;
	}): Promise<StreamerWebhookResult> {
		const experiment = await this.deps.instanceConfigRepository.getStreamerModeConfig();
		if (!experiment.enabled) return NOT_FOUND;
		const {streamer} = await this.deps.instanceConfigRepository.getInstanceIntegrationsConfig();
		const secret = streamer.twitch_eventsub_secret;
		if (!secret) return NOT_FOUND;
		if (!params.messageId || !params.messageType || !params.timestamp || !params.signature) {
			return BAD_REQUEST;
		}
		const verified = verifyTwitchEventSubSignature({
			secret,
			messageId: params.messageId,
			timestamp: params.timestamp,
			signatureHeader: params.signature,
			body: params.rawBody,
		});
		if (!verified) return FORBIDDEN;
		let payload: TwitchEventSubPayload;
		try {
			payload = JSON.parse(params.rawBody) as TwitchEventSubPayload;
		} catch {
			return BAD_REQUEST;
		}
		if (params.messageType === 'webhook_callback_verification') {
			if (typeof payload.challenge !== 'string') return BAD_REQUEST;
			return {status: 200, body: payload.challenge, contentType: 'text/plain'};
		}
		if (params.messageType === 'revocation') {
			Logger.warn(
				{type: payload.subscription?.type, status: payload.subscription?.status},
				'Twitch revoked an EventSub subscription; the subscription sync will recreate it',
			);
			return RECEIVED;
		}
		if (params.messageType !== 'notification') {
			return RECEIVED;
		}
		if (this.seenTwitchMessageIds.checkAndRecord(params.messageId, Date.now())) {
			return RECEIVED;
		}
		const subscriptionType = payload.subscription?.type;
		const broadcasterUserId = payload.event?.broadcaster_user_id ?? payload.subscription?.condition?.broadcaster_user_id;
		if (!broadcasterUserId || (subscriptionType !== 'stream.online' && subscriptionType !== 'stream.offline')) {
			return RECEIVED;
		}
		try {
			const status =
				subscriptionType === 'stream.online'
					? await this.twitchOnlineStatus(broadcasterUserId, payload.event?.started_at ?? null)
					: offlineStreamerLiveStatus();
			await this.observe('twitch', broadcasterUserId, status);
		} catch (error) {
			// Processing failures are logged, not signalled back: answering
			// with an error would make Twitch retry and eventually revoke
			// the subscription, while the polling sweep keeps covering the
			// channel in the meantime.
			Logger.error({error, broadcasterUserId}, 'Failed to process Twitch EventSub notification');
		}
		return RECEIVED;
	}

	async handleKickWebhook(params: {
		messageId: string | null;
		timestamp: string | null;
		signature: string | null;
		eventType: string | null;
		rawBody: string;
	}): Promise<StreamerWebhookResult> {
		const experiment = await this.deps.instanceConfigRepository.getStreamerModeConfig();
		if (!experiment.enabled) return NOT_FOUND;
		if (!params.messageId || !params.timestamp || !params.signature) {
			return BAD_REQUEST;
		}
		let appToken: string | null = null;
		try {
			appToken = await new KickStreamerClient(() => this.platformCredentials('kick')).getAppAccessToken();
		} catch {
			// The public key endpoint answers without credentials; the token
			// is only a fallback for the key fetch.
			appToken = null;
		}
		const verified = await verifyKickWebhookDelivery({
			messageId: params.messageId,
			timestamp: params.timestamp,
			signatureHeader: params.signature,
			body: params.rawBody,
			appToken,
		});
		if (!verified) return FORBIDDEN;
		if (params.eventType !== 'livestream.status.updated') {
			return RECEIVED;
		}
		if (this.seenKickMessageIds.checkAndRecord(params.messageId, Date.now())) {
			return RECEIVED;
		}
		let payload: KickLivestreamStatusPayload;
		try {
			payload = JSON.parse(params.rawBody) as KickLivestreamStatusPayload;
		} catch {
			return BAD_REQUEST;
		}
		const broadcasterUserId = payload.broadcaster?.user_id;
		if (broadcasterUserId === undefined) {
			return RECEIVED;
		}
		try {
			const status: StreamerLiveStatus = payload.is_live
				? {
						live: true,
						title: payload.title || null,
						startedAt: payload.started_at || null,
						viewerCount: null,
					}
				: offlineStreamerLiveStatus();
			await this.observe('kick', String(broadcasterUserId), status);
		} catch (error) {
			Logger.error({error, broadcasterUserId}, 'Failed to process Kick webhook event');
		}
		return RECEIVED;
	}

	private async observe(platform: 'twitch' | 'kick', platformChannelId: string, status: StreamerLiveStatus): Promise<void> {
		const watched = await this.sessions.findWatchedLinks(platform, platformChannelId);
		for (const {config, link} of watched) {
			await this.sessions.observeLiveStatus({config, link, status});
		}
	}

	/**
	 * The stream.online event carries no title, so the alert's title is read
	 * back from Helix (the same call the sweep makes). If Helix cannot be
	 * reached the event itself is still enough to open the session.
	 */
	private async twitchOnlineStatus(broadcasterUserId: string, startedAt: string | null): Promise<StreamerLiveStatus> {
		try {
			const client = new TwitchStreamerClient(() => this.platformCredentials('twitch'));
			return await client.getLiveStatus(broadcasterUserId);
		} catch {
			return {live: true, title: null, startedAt, viewerCount: null};
		}
	}

	private async platformCredentials(
		target: 'twitch' | 'kick',
	): Promise<{clientId: string | null; clientSecret: string | null}> {
		const {streamer} = await this.deps.instanceConfigRepository.getInstanceIntegrationsConfig();
		return target === 'twitch'
			? {clientId: streamer.twitch_client_id, clientSecret: streamer.twitch_client_secret}
			: {clientId: streamer.kick_client_id, clientSecret: streamer.kick_client_secret};
	}
}
