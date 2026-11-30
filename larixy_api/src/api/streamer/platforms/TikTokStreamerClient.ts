// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	offlineStreamerLiveStatus,
	STREAMER_BROWSER_USER_AGENT,
	StreamerPlatformError,
	streamerPlatformFetch,
	type ResolvedStreamerChannel,
	type StreamerChannelLocator,
	type StreamerLiveStatus,
	type StreamerPlatformClient,
} from '@app/api/streamer/platforms/StreamerPlatformClient';

const TIKTOK_BASE = 'https://www.tiktok.com';
// TikTok live room status for a room that is broadcasting right now. An
// offline account keeps its last room in the page with status 4 (ended), so
// a non-empty room id alone never means live.
const TIKTOK_ROOM_STATUS_LIVE = 2;

const TIKTOK_HEADERS = {
	'User-Agent': STREAMER_BROWSER_USER_AGENT,
	'Accept-Language': 'en-US,en;q=0.9',
};

interface TikTokLivePageData {
	platformChannelId: string;
	platformLogin: string;
	displayName: string;
	avatarUrl: string | null;
	live: StreamerLiveStatus;
}

// The /live page embeds the room owner's user object followed by its
// liveRoom object. The same page also embeds other users' rooms as
// recommendations, so every field is read from the window around the
// owner's own uniqueId anchor, never from the first match in the page.
export class TikTokStreamerClient implements StreamerPlatformClient {
	readonly platform = 'tiktok' as const;

	async resolveChannel(locator: StreamerChannelLocator): Promise<ResolvedStreamerChannel> {
		if (locator.kind !== 'handle') {
			throw new StreamerPlatformError('not_found', 'TikTok channels are resolved by handle');
		}
		const data = await this.fetchChannelData(locator.handle.replace(/^@/, ''));
		return {
			platformChannelId: data.platformChannelId,
			platformLogin: data.platformLogin,
			displayName: data.displayName,
			avatarUrl: data.avatarUrl,
			canonicalUrl: `${TIKTOK_BASE}/@${data.platformLogin}`,
			live: data.live,
		};
	}

	async getLiveStatus(_platformChannelId: string, platformLogin: string): Promise<StreamerLiveStatus> {
		const data = await this.fetchChannelData(platformLogin);
		return data.live;
	}

	private async fetchChannelData(login: string): Promise<TikTokLivePageData> {
		// The profile page leaves roomId empty even while the account is
		// live; the /live page is the one that carries the current room.
		const page = await this.fetchPage(`${TIKTOK_BASE}/@${encodeURIComponent(login)}/live`);
		return parseTikTokLivePage(page, login);
	}

	private async fetchPage(url: string): Promise<string> {
		const response = await streamerPlatformFetch(url, {headers: TIKTOK_HEADERS});
		if (response.status === 404) {
			throw new StreamerPlatformError('not_found', 'That TikTok channel does not exist');
		}
		if (!response.ok) {
			throw new StreamerPlatformError('unavailable', `TikTok answered ${response.status}`);
		}
		return response.text();
	}
}

export function parseTikTokLivePage(page: string, login: string): TikTokLivePageData {
	if (!page.includes('__UNIVERSAL_DATA_FOR_REHYDRATION__')) {
		// A block or consent page instead of the app payload: transient from
		// the sweep's point of view, and never a reason to report offline.
		throw new StreamerPlatformError('unavailable', 'TikTok did not answer with channel metadata');
	}
	const anchorPattern = new RegExp(`"uniqueId":"(${escapeRegExp(login)})"`, 'i');
	const anchor = anchorPattern.exec(page);
	if (!anchor?.[1]) {
		throw new StreamerPlatformError('not_found', 'That TikTok channel does not exist');
	}
	const before = page.slice(Math.max(0, anchor.index - 1200), anchor.index);
	const after = page.slice(anchor.index, anchor.index + 2000);
	const platformChannelId = lastMatch(before, /"id":"(\d+)"/g);
	if (!platformChannelId) {
		throw new StreamerPlatformError('unavailable', 'TikTok did not answer with a channel id');
	}
	const roomId = firstMatch(after, /"roomId":"(\d*)"/);
	const liveRoomIndex = after.indexOf('"liveRoom":{');
	const liveRoom = liveRoomIndex === -1 ? null : after.slice(liveRoomIndex, liveRoomIndex + 900);
	const roomStatus = liveRoom ? Number(firstMatch(liveRoom, /"status":(\d+)/) ?? NaN) : null;
	// The room object's status is authoritative when present; the owner
	// object's own status (the first one after its roomId) is the fallback
	// for page shapes without a liveRoom block.
	const roomIdIndex = after.indexOf('"roomId"');
	const userStatus =
		roomIdIndex === -1 ? null : Number(firstMatch(after.slice(roomIdIndex), /"status":(\d+)/) ?? NaN);
	const statusSaysLive = liveRoom ? roomStatus === TIKTOK_ROOM_STATUS_LIVE : userStatus === TIKTOK_ROOM_STATUS_LIVE;
	const isLive = roomId !== null && roomId !== '' && statusSaysLive;
	let live: StreamerLiveStatus = offlineStreamerLiveStatus();
	if (isLive && liveRoom) {
		const title = firstMatch(liveRoom, /"title":"((?:[^"\\]|\\.)*)"/);
		const startTimeSeconds = Number(firstMatch(liveRoom, /"startTime":(\d+)/) ?? 0);
		const userCount = Number(firstMatch(liveRoom, /"userCount":(\d+)/) ?? 0);
		live = {
			live: true,
			title: title ? decodeJsonString(title) : null,
			startedAt: startTimeSeconds > 0 ? new Date(startTimeSeconds * 1000).toISOString() : null,
			viewerCount: userCount > 0 ? userCount : null,
		};
	}
	const nickname = lastMatch(before, /"nickname":"((?:[^"\\]|\\.)*)"/g);
	const avatar = lastMatch(before, /"avatarLarger":"((?:[^"\\]|\\.)*)"/g);
	return {
		platformChannelId,
		platformLogin: anchor[1],
		displayName: nickname ? decodeJsonString(nickname) : anchor[1],
		avatarUrl: avatar ? decodeJsonString(avatar) : null,
		live,
	};
}

function firstMatch(page: string, pattern: RegExp): string | null {
	const match = pattern.exec(page);
	return match?.[1] ?? null;
}

function lastMatch(page: string, pattern: RegExp): string | null {
	let result: string | null = null;
	for (const match of page.matchAll(pattern)) {
		if (match[1]) result = match[1];
	}
	return result;
}

function decodeJsonString(value: string): string {
	try {
		return JSON.parse(`"${value}"`) as string;
	} catch {
		return value;
	}
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
