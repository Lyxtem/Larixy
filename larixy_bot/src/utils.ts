// SPDX-License-Identifier: AGPL-3.0-or-later

import {tr, type Lang} from './i18n';

/** Convert '30s', '5m', '2h', '1d' to seconds. Null when invalid. */
export function parseTime(input: string): number | null {
	const match = /^(\d+)([smhd]?)$/.exec(input.trim().toLowerCase());
	if (!match) {
		return null;
	}
	const units: Record<string, number> = {s: 1, m: 60, h: 3600, d: 86400};
	const unit = match[2] ?? '';
	return Number.parseInt(match[1], 10) * (unit ? units[unit] : 1);
}

/** Human-readable duration in the given language. */
export function formatDuration(seconds: number, lang: Lang = 'es'): string {
	if (seconds >= 86400) {
		return `${Math.floor(seconds / 86400)} ${tr(lang, 'dur_day')}`;
	}
	if (seconds >= 3600) {
		return `${Math.floor(seconds / 3600)} ${tr(lang, 'dur_hour')}`;
	}
	if (seconds >= 60) {
		return `${Math.floor(seconds / 60)} ${tr(lang, 'dur_minute')}`;
	}
	return `${seconds} ${tr(lang, 'dur_second')}`;
}

/** Extract the id from a mention (<@123>, <@!123>, <#123>, <@&123>) or a bare id. */
export function extractMentionId(token: string): string | null {
	const trimmed = token.trim();
	const match = /^<[@#][!&]?(\d+)>$/.exec(trimmed);
	if (match) {
		return match[1];
	}
	return /^\d+$/.test(trimmed) ? trimmed : null;
}

export function isId(token: string): boolean {
	return /^\d+$/.test(token.trim());
}

/** Number emojis for polls: 1️⃣ … 9️⃣ and 🔟. */
export const NUMBER_EMOJIS: string[] = [...Array(9)].map((_, i) => `${i + 1}\uFE0F\u20E3`).concat(['\u{1F51F}']);

/**
 * Reasonable link detection for the automod: URLs with a scheme, with
 * www., or bare domains with common TLDs (including .gg, typical of
 * invites). Not exhaustive; when in doubt it does not delete.
 */
export const URL_RE =
	/(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|net|org|gg|io|me|tv|xyz|app|dev|info|co|es|online|site|club)(?:\/\S*)?/i;

/** Built-in command names (and aliases): a custom command can never take one. */
export const NATIVE_COMMANDS = new Set([
	'help',
	'ping',
	'config',
	'prefix',
	'welcome',
	'autorole',
	'logs',
	'warn',
	'warnings',
	'timeout',
	'untimeout',
	'kick',
	'ban',
	'unban',
	'purge',
	'reactionrole',
	'rr',
	'poll',
	'suggest',
	'suggestcfg',
	'rank',
	'top',
	'levels',
	'levelrole',
	'addcmd',
	'delcmd',
	'cmds',
	'automod',
]);

/**
 * Interpret an emoji written in a command. Returns
 * [key, display, restParam]:
 * - Custom `<:name:id>` or `<a:name:id>`: the key is the id (stable
 *   even if the name changes), display is the token as written, and
 *   the REST parameter is `name:id`.
 * - Unicode: key, display and parameter are the character itself.
 */
export function parseEmojiToken(token: string): [string, string, string] {
	const trimmed = token.trim();
	const match = /^<a?:([A-Za-z0-9_]{2,32}):(\d+)>$/.exec(trimmed);
	if (match) {
		return [match[2], trimmed, `${match[1]}:${match[2]}`];
	}
	return [trimmed, trimmed, trimmed];
}

/** Accumulated XP needed to reach `level`: 100·level². */
export function xpForLevel(level: number): number {
	return 100 * level * level;
}

/** Level for an XP total: the largest L such that 100·L² ≤ xp. */
export function levelFromXp(xp: number): number {
	return Math.floor(Math.sqrt(Math.max(0, Math.floor(xp)) / 100));
}

export function nowUtc(): Date {
	return new Date();
}

/** ISO 8601 with a Z suffix, as the API expects. */
export function isoZ(date: Date): string {
	return date.toISOString();
}

export const COLORS = {
	blue: 0x5865f2,
	green: 0x57f287,
	red: 0xed4245,
	yellow: 0xfee75c,
	grey: 0x99aab5,
} as const;

export function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
