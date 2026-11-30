// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ChannelRepository} from '@app/api/channel/ChannelRepository';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import type {
	GuildStreamerConfigRow,
	GuildStreamerLiveStateRow,
	StreamerLinkUdt,
} from '@app/api/database/types/StreamerTypes';
import {SYSTEM_THREAD_VIEWER} from '@app/api/experiment/ChannelThreadsGate';
import type {GuildRepository} from '@app/api/guild/repositories/GuildRepository';
import type {InstanceConfigRepository} from '@app/api/instance/InstanceConfigRepository';
import {Logger} from '@app/api/Logger';
import {createRequestCache, type RequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import type {User} from '@app/api/models/User';
import type {StreamerConfigRepository} from '@app/api/streamer/StreamerConfigRepository';
import type {StreamerLiveStatus} from '@app/api/streamer/platforms/StreamerPlatformClient';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {MessageFlags} from '@larixy/constants/src/ChannelConstants';
import {streamerModeGuildActive} from '@larixy/schema/src/domains/admin/StreamerModeSchemas';
import {ms} from 'itty-time';

const PAGE_SIZE = 100;
export const STREAMER_GRACE_WINDOW_MS = ms('10 minutes');
const MAX_TITLE_LENGTH = 200;

export interface StreamerLiveSessionDeps {
	configRepository: StreamerConfigRepository;
	instanceConfigRepository: InstanceConfigRepository;
	channelRepository: ChannelRepository;
	guildRepository: GuildRepository;
	channelService: ChannelService;
	userRepository: UserRepository;
}

export interface StreamerSessionContext {
	systemUser: User;
	requestCache: RequestCache;
}

export type StreamerObservationOutcome =
	| 'alerted'
	| 'resumed'
	| 'live_seen'
	| 'offline_seen'
	| 'closed'
	| 'unchanged';

export function sanitizeStreamTitle(title: string): string {
	return title
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/<@[!&]?\d+>|<#\d+>/g, '@…')
		.replace(/@(everyone|here)/gi, '@​$1')
		.slice(0, MAX_TITLE_LENGTH);
}

export function emptyStreamerLiveState(
	config: GuildStreamerConfigRow,
	link: StreamerLinkUdt,
): GuildStreamerLiveStateRow {
	return {
		guild_id: config.guild_id,
		platform: link.platform,
		platform_channel_id: link.platform_channel_id,
		state: 'offline',
		session_started_at: null,
		session_title: null,
		last_seen_live_at: null,
		last_seen_offline_at: null,
		alert_message_id: null,
		alerted: false,
		alert_closed_at: null,
	};
}

function formatSessionDuration(startedAt: Date, endedAt: Date): string | null {
	const totalMinutes = Math.floor((endedAt.getTime() - startedAt.getTime()) / 60_000);
	if (totalMinutes < 1) return null;
	if (totalMinutes < 60) return `${totalMinutes} min`;
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

/**
 * The single live-session state machine for streamer mode. The polling sweep
 * and the platform webhook receivers both feed their observations through
 * here, so a session opens and closes exactly once no matter which source
 * notices first, and polling keeps working as a fallback for guilds and
 * platforms without events.
 *
 * The rules are the v1 rules, plus the v2 close: when a session has been
 * offline for longer than the grace window, the original alert message is
 * edited into its closed state. The close marker is written before editing,
 * so a crash can lose the edit but can never apply it twice.
 */
export class StreamerLiveSessionService {
	constructor(private readonly deps: StreamerLiveSessionDeps) {}

	/**
	 * Applies one live-status observation (from a poll or a webhook event) to
	 * the stored state of a watched link, publishing or closing the alert when
	 * the transition calls for it.
	 */
	async observeLiveStatus(params: {
		config: GuildStreamerConfigRow;
		link: StreamerLinkUdt;
		status: StreamerLiveStatus;
		context?: StreamerSessionContext;
		now?: Date;
	}): Promise<StreamerObservationOutcome> {
		const {config, link, status} = params;
		const now = params.now ?? new Date();
		const state =
			(await this.deps.configRepository.getLiveState(config.guild_id, link.platform, link.platform_channel_id)) ??
			emptyStreamerLiveState(config, link);
		if (!status.live) {
			if (state.state === 'live') {
				await this.deps.configRepository.upsertLiveState({...state, state: 'offline', last_seen_offline_at: now});
				return 'offline_seen';
			}
			const closed = await this.closeSessionIfExpired({config, link, state, now, context: params.context});
			return closed ? 'closed' : 'unchanged';
		}
		if (state.state === 'live') {
			await this.deps.configRepository.upsertLiveState({...state, last_seen_live_at: now});
			return 'live_seen';
		}
		const withinGrace =
			state.alerted &&
			state.alert_closed_at === null &&
			state.last_seen_offline_at !== null &&
			now.getTime() - state.last_seen_offline_at.getTime() <= STREAMER_GRACE_WINDOW_MS;
		if (withinGrace) {
			// The stream dropped and came back inside the grace window: same
			// session, no second alert.
			await this.deps.configRepository.upsertLiveState({...state, state: 'live', last_seen_live_at: now});
			return 'resumed';
		}
		const context = params.context ?? (await this.createContext());
		try {
			const published = await this.publishLiveAlert({config, link, status, state, context, now});
			return published ? 'alerted' : 'unchanged';
		} finally {
			if (!params.context) context.requestCache.clear();
		}
	}

	/**
	 * Edits the alert of a session that has been offline past the grace
	 * window into its closed state. Returns true when this call closed the
	 * session. The closed content carries no role mention and the edit pins
	 * `allowed_mentions` to nothing, so closing an alert never pings anyone
	 * a second time.
	 */
	async closeSessionIfExpired(params: {
		config: GuildStreamerConfigRow;
		link: StreamerLinkUdt;
		state: GuildStreamerLiveStateRow;
		now: Date;
		context?: StreamerSessionContext;
	}): Promise<boolean> {
		const {config, link, state, now} = params;
		if (state.state !== 'offline' || !state.alerted || state.alert_closed_at !== null) {
			return false;
		}
		if (state.last_seen_offline_at === null) {
			return false;
		}
		if (now.getTime() - state.last_seen_offline_at.getTime() <= STREAMER_GRACE_WINDOW_MS) {
			return false;
		}
		// The close marker is written before editing: a crash between the two
		// can lose this edit, but can never apply it twice.
		await this.deps.configRepository.upsertLiveState({...state, alert_closed_at: now});
		if (state.alert_message_id === null || config.alerts_channel_id === null) {
			return true;
		}
		const context = params.context ?? (await this.createContext());
		try {
			const titlePart = state.session_title ? ` — ${state.session_title}` : '';
			let content = `⚫ **${link.display_name} estuvo en directo**${titlePart}\n${link.url}`;
			if (state.session_started_at !== null) {
				const duration = formatSessionDuration(state.session_started_at, state.last_seen_offline_at);
				if (duration !== null) {
					content += `\n⏱️ Duración: ${duration}`;
				}
			}
			await this.deps.channelService.messages.edit.editMessage({
				userId: context.systemUser.id,
				viewer: SYSTEM_THREAD_VIEWER,
				channelId: config.alerts_channel_id,
				messageId: state.alert_message_id,
				data: {content, flags: MessageFlags.SUPPRESS_EMBEDS, allowed_mentions: {parse: []}},
				requestCache: context.requestCache,
			});
		} catch (error) {
			// The alert may have been deleted by a moderator, or the channel is
			// gone. The session stays closed either way: the failure only
			// exists in internal logs, never in front of members.
			Logger.warn(
				{guildId: config.guild_id.toString(), platform: link.platform, error},
				'Could not edit the streamer alert into its closed state',
			);
		} finally {
			if (!params.context) context.requestCache.clear();
		}
		return true;
	}

	/**
	 * Finds every experiment guild currently watching a platform channel.
	 * Used by the webhook receivers, which know the channel but not the
	 * guilds. Applies the same gates as the sweep: experiment on, config
	 * enabled and active, guild on the whitelist.
	 */
	async findWatchedLinks(
		platform: string,
		platformChannelId: string,
	): Promise<Array<{config: GuildStreamerConfigRow; link: StreamerLinkUdt}>> {
		const experiment = await this.deps.instanceConfigRepository.getStreamerModeConfig();
		if (!experiment.enabled) return [];
		const matches: Array<{config: GuildStreamerConfigRow; link: StreamerLinkUdt}> = [];
		let pageState: string | null = null;
		do {
			const page = await this.deps.configRepository.listConfigsPage(PAGE_SIZE, pageState);
			pageState = page.pageState;
			for (const config of page.rows) {
				if (!config.enabled || config.status !== 'active') continue;
				if (!streamerModeGuildActive(experiment, config.guild_id.toString())) continue;
				for (const link of config.links) {
					if (link.platform === platform && link.platform_channel_id === platformChannelId) {
						matches.push({config, link});
					}
				}
			}
		} while (pageState);
		return matches;
	}

	private async createContext(): Promise<StreamerSessionContext> {
		const systemUser = await this.deps.userRepository.findUniqueAssert(SYSTEM_USER_ID);
		return {systemUser, requestCache: createRequestCache()};
	}

	private async markConfigNeedsReview(config: GuildStreamerConfigRow, reason: string): Promise<void> {
		Logger.warn({guildId: config.guild_id.toString(), reason}, 'Streamer config marked as needs_review');
		if (config.status === 'needs_review') return;
		await this.deps.configRepository.upsertConfig({...config, status: 'needs_review', updated_at: new Date()});
	}

	private async publishLiveAlert(params: {
		config: GuildStreamerConfigRow;
		link: StreamerLinkUdt;
		status: StreamerLiveStatus;
		state: GuildStreamerLiveStateRow;
		context: StreamerSessionContext;
		now: Date;
	}): Promise<boolean> {
		const {config, link, status, state, context, now} = params;
		const alertsChannelId = config.alerts_channel_id;
		if (alertsChannelId === null) {
			await this.markConfigNeedsReview(config, 'alerts channel is not configured');
			return false;
		}
		const channel = await this.deps.channelRepository.channelData.findUnique(alertsChannelId);
		if (!channel || channel.guildId !== config.guild_id) {
			await this.markConfigNeedsReview(config, 'alerts channel no longer exists');
			return false;
		}
		let mentionRoleId: string | null = null;
		let roleMissing = false;
		if (config.mention_role) {
			if (config.alerts_role_id === null) {
				roleMissing = true;
			} else {
				const role = await this.deps.guildRepository.getRole(config.alerts_role_id, config.guild_id);
				if (role) {
					mentionRoleId = config.alerts_role_id.toString();
				} else {
					roleMissing = true;
				}
			}
		}
		const startedAt = status.startedAt ? new Date(status.startedAt) : null;
		const sessionTitle = status.title ? sanitizeStreamTitle(status.title) : null;
		const liveState: GuildStreamerLiveStateRow = {
			...state,
			state: 'live',
			session_started_at: startedAt && !Number.isNaN(startedAt.getTime()) ? startedAt : now,
			session_title: sessionTitle,
			last_seen_live_at: now,
			last_seen_offline_at: null,
			alert_message_id: null,
			alerted: true,
			alert_closed_at: null,
		};
		// The state transition is written before publishing: a crash between
		// the two can lose this alert, but can never duplicate it.
		await this.deps.configRepository.upsertLiveState(liveState);
		const titlePart = sessionTitle ? ` — ${sessionTitle}` : '';
		let content = `🔴 **${link.display_name} está en directo**${titlePart}\n${link.url}`;
		if (mentionRoleId !== null) {
			content += `\n<@&${mentionRoleId}>`;
		}
		const {message} = await this.deps.channelService.messages.send.sendMessage({
			user: context.systemUser,
			viewer: SYSTEM_THREAD_VIEWER,
			channelId: alertsChannelId,
			data: {content, flags: MessageFlags.SUPPRESS_EMBEDS},
			requestCache: context.requestCache,
		});
		await this.deps.configRepository.upsertLiveState({...liveState, alert_message_id: message.id});
		if (roleMissing) {
			await this.markConfigNeedsReview(config, 'alerts role no longer exists');
		}
		return true;
	}
}
