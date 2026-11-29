// SPDX-License-Identifier: AGPL-3.0-or-later

import {DatabaseSync} from 'node:sqlite';
import {normalizeLang} from './i18n';
import {isoZ, nowUtc} from './utils';

/**
 * Persistence (SQLite, via node's built-in driver — no native
 * dependency). Nothing critical lives only in memory: per-guild
 * configuration (including its language) and the warnings are stored
 * in a local SQLite database. The schema is identical to the Python
 * bot's, so a database file can move between the two.
 */

export interface GuildConfig {
	guild_id: string;
	prefix: string;
	lang: string;
	welcome_enabled: number;
	welcome_channel_id: string | null;
	welcome_message: string | null;
	autorole_id: string | null;
	log_channel_id: string | null;
}

export interface WarningRow {
	id: number;
	guild_id: string;
	user_id: string;
	moderator_id: string;
	reason: string;
	created_at: string;
}

export interface RrPanelRow {
	message_id: string;
	guild_id: string;
	channel_id: string;
	title: string;
	created_at: string;
}

export interface RrBindingRow {
	message_id: string;
	emoji_key: string;
	emoji_display: string;
	role_id: string;
}

export interface XpRow {
	guild_id: string;
	user_id: string;
	xp: number;
	last_xp_at: number;
}

const DEFAULT_PREFIX = '!';

const CONFIG_KEYS = [
	'prefix',
	'lang',
	'welcome_enabled',
	'welcome_channel_id',
	'welcome_message',
	'autorole_id',
	'log_channel_id',
] as const;

export type ConfigChanges = Partial<Pick<GuildConfig, (typeof CONFIG_KEYS)[number]>>;

export class Store {
	private readonly db: DatabaseSync;

	constructor(path: string) {
		this.db = new DatabaseSync(path);
		this.createTables();
	}

	private createTables(): void {
		this.db.exec(`
			CREATE TABLE IF NOT EXISTS guild_config (
				guild_id            TEXT PRIMARY KEY,
				prefix              TEXT NOT NULL DEFAULT '!',
				lang                TEXT NOT NULL DEFAULT 'es',
				welcome_enabled     INTEGER NOT NULL DEFAULT 0,
				welcome_channel_id  TEXT,
				welcome_message     TEXT,
				autorole_id         TEXT,
				log_channel_id      TEXT,
				updated_at          TEXT NOT NULL DEFAULT ''
			);
			CREATE TABLE IF NOT EXISTS warnings (
				id            INTEGER PRIMARY KEY AUTOINCREMENT,
				guild_id      TEXT NOT NULL,
				user_id       TEXT NOT NULL,
				moderator_id  TEXT NOT NULL,
				reason        TEXT NOT NULL DEFAULT '',
				created_at    TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS idx_warnings_guild_user ON warnings (guild_id, user_id);
			CREATE TABLE IF NOT EXISTS rr_panels (
				message_id  TEXT PRIMARY KEY,
				guild_id    TEXT NOT NULL,
				channel_id  TEXT NOT NULL,
				title       TEXT NOT NULL DEFAULT '',
				created_at  TEXT NOT NULL DEFAULT ''
			);
			CREATE TABLE IF NOT EXISTS rr_bindings (
				message_id     TEXT NOT NULL,
				emoji_key      TEXT NOT NULL,
				emoji_display  TEXT NOT NULL DEFAULT '',
				role_id        TEXT NOT NULL,
				PRIMARY KEY (message_id, emoji_key)
			);
			CREATE TABLE IF NOT EXISTS xp_users (
				guild_id    TEXT NOT NULL,
				user_id     TEXT NOT NULL,
				xp          INTEGER NOT NULL DEFAULT 0,
				last_xp_at  REAL NOT NULL DEFAULT 0,
				PRIMARY KEY (guild_id, user_id)
			);
			CREATE TABLE IF NOT EXISTS custom_cmds (
				guild_id  TEXT NOT NULL,
				name      TEXT NOT NULL,
				response  TEXT NOT NULL,
				PRIMARY KEY (guild_id, name)
			);
			CREATE TABLE IF NOT EXISTS guild_kv (
				guild_id  TEXT NOT NULL,
				key       TEXT NOT NULL,
				value     TEXT NOT NULL DEFAULT '',
				PRIMARY KEY (guild_id, key)
			);
		`);
		// Migration: databases created before the language setting existed.
		const columns = this.db.prepare('PRAGMA table_info(guild_config)').all() as Array<{name: string}>;
		if (!columns.some((column) => column.name === 'lang')) {
			this.db.exec("ALTER TABLE guild_config ADD COLUMN lang TEXT NOT NULL DEFAULT 'es'");
		}
	}

	close(): void {
		try {
			this.db.close();
		} catch {
			// Already closed.
		}
	}

	// --- Guild configuration ---

	getConfig(guildId: string): GuildConfig {
		const row = this.db
			.prepare('SELECT * FROM guild_config WHERE guild_id = ?')
			.get(guildId) as GuildConfig | undefined;
		if (!row) {
			return {
				guild_id: guildId,
				prefix: DEFAULT_PREFIX,
				lang: 'es',
				welcome_enabled: 0,
				welcome_channel_id: null,
				welcome_message: null,
				autorole_id: null,
				log_channel_id: null,
			};
		}
		return row;
	}

	setConfig(guildId: string, changes: ConfigChanges): GuildConfig {
		const current = this.getConfig(guildId);
		const merged: Record<string, unknown> = {...current};
		for (const key of CONFIG_KEYS) {
			if (changes[key] !== undefined) {
				merged[key] = changes[key];
			}
		}
		if (changes.lang !== undefined) {
			// An unrecognized language is dropped, like the Python bot's:
			// the stored language then stays as it was.
			const normalized = normalizeLang(changes.lang);
			if (normalized !== null) {
				merged.lang = normalized;
			} else {
				merged.lang = current.lang;
			}
		}
		this.db
			.prepare(
				`INSERT INTO guild_config (guild_id, prefix, lang, welcome_enabled,
					welcome_channel_id, welcome_message, autorole_id, log_channel_id, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
				 ON CONFLICT(guild_id) DO UPDATE SET
					prefix = excluded.prefix,
					lang = excluded.lang,
					welcome_enabled = excluded.welcome_enabled,
					welcome_channel_id = excluded.welcome_channel_id,
					welcome_message = excluded.welcome_message,
					autorole_id = excluded.autorole_id,
					log_channel_id = excluded.log_channel_id,
					updated_at = excluded.updated_at`,
			)
			.run(
				merged.guild_id as string,
				merged.prefix as string,
				merged.lang as string,
				merged.welcome_enabled as number,
				merged.welcome_channel_id as string | null,
				merged.welcome_message as string | null,
				merged.autorole_id as string | null,
				merged.log_channel_id as string | null,
				isoZ(nowUtc()),
			);
		return this.getConfig(guildId);
	}

	// --- Warnings ---

	addWarning(guildId: string, userId: string, moderatorId: string, reason: string): number {
		const result = this.db
			.prepare('INSERT INTO warnings (guild_id, user_id, moderator_id, reason, created_at) VALUES (?, ?, ?, ?, ?)')
			.run(guildId, userId, moderatorId, reason, isoZ(nowUtc()));
		return Number(result.lastInsertRowid);
	}

	getWarnings(guildId: string, userId: string): WarningRow[] {
		return this.db
			.prepare('SELECT * FROM warnings WHERE guild_id = ? AND user_id = ? ORDER BY id ASC')
			.all(guildId, userId) as unknown as WarningRow[];
	}

	countWarnings(guildId: string, userId: string): number {
		const row = this.db
			.prepare('SELECT COUNT(*) AS n FROM warnings WHERE guild_id = ? AND user_id = ?')
			.get(guildId, userId) as {n: number};
		return row.n;
	}

	clearWarnings(guildId: string, userId: string): number {
		const result = this.db.prepare('DELETE FROM warnings WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
		return Number(result.changes);
	}

	// --- Reaction roles ---

	rrCreatePanel(guildId: string, channelId: string, messageId: string, title: string): void {
		this.db
			.prepare(
				'INSERT OR REPLACE INTO rr_panels (message_id, guild_id, channel_id, title, created_at) VALUES (?, ?, ?, ?, ?)',
			)
			.run(messageId, guildId, channelId, title, isoZ(nowUtc()));
	}

	rrGetPanel(messageId: string): RrPanelRow | null {
		const row = this.db.prepare('SELECT * FROM rr_panels WHERE message_id = ?').get(messageId) as
			| RrPanelRow
			| undefined;
		return row ?? null;
	}

	rrListPanels(guildId: string): RrPanelRow[] {
		return this.db
			.prepare('SELECT * FROM rr_panels WHERE guild_id = ? ORDER BY created_at ASC')
			.all(guildId) as unknown as RrPanelRow[];
	}

	rrDeletePanel(messageId: string): boolean {
		const result = this.db.prepare('DELETE FROM rr_panels WHERE message_id = ?').run(messageId);
		this.db.prepare('DELETE FROM rr_bindings WHERE message_id = ?').run(messageId);
		return Number(result.changes) > 0;
	}

	rrSetBinding(messageId: string, emojiKey: string, emojiDisplay: string, roleId: string): void {
		this.db
			.prepare(
				'INSERT OR REPLACE INTO rr_bindings (message_id, emoji_key, emoji_display, role_id) VALUES (?, ?, ?, ?)',
			)
			.run(messageId, emojiKey, emojiDisplay, roleId);
	}

	rrRemoveBinding(messageId: string, emojiKey: string): boolean {
		const result = this.db
			.prepare('DELETE FROM rr_bindings WHERE message_id = ? AND emoji_key = ?')
			.run(messageId, emojiKey);
		return Number(result.changes) > 0;
	}

	rrGetBinding(messageId: string, emojiKey: string): string | null {
		const row = this.db
			.prepare('SELECT role_id FROM rr_bindings WHERE message_id = ? AND emoji_key = ?')
			.get(messageId, emojiKey) as {role_id: string} | undefined;
		return row?.role_id ?? null;
	}

	rrListBindings(messageId: string): RrBindingRow[] {
		return this.db.prepare('SELECT * FROM rr_bindings WHERE message_id = ?').all(messageId) as unknown as RrBindingRow[];
	}

	// --- XP / levels ---

	xpGet(guildId: string, userId: string): XpRow | null {
		const row = this.db
			.prepare('SELECT * FROM xp_users WHERE guild_id = ? AND user_id = ?')
			.get(guildId, userId) as XpRow | undefined;
		return row ?? null;
	}

	xpAdd(guildId: string, userId: string, amount: number, nowEpoch: number): XpRow {
		this.db
			.prepare(
				`INSERT INTO xp_users (guild_id, user_id, xp, last_xp_at) VALUES (?, ?, ?, ?)
				 ON CONFLICT(guild_id, user_id) DO UPDATE SET
					xp = xp + excluded.xp,
					last_xp_at = excluded.last_xp_at`,
			)
			.run(guildId, userId, amount, nowEpoch);
		const row = this.xpGet(guildId, userId);
		if (!row) {
			throw new Error('xp row missing after insert');
		}
		return row;
	}

	xpTop(guildId: string, limit = 10): XpRow[] {
		return this.db
			.prepare('SELECT * FROM xp_users WHERE guild_id = ? ORDER BY xp DESC, user_id ASC LIMIT ?')
			.all(guildId, limit) as unknown as XpRow[];
	}

	/** [1-based position, total users with XP] or null when the user has none. */
	xpPosition(guildId: string, userId: string): [number, number] | null {
		const row = this.xpGet(guildId, userId);
		if (!row) {
			return null;
		}
		const above = this.db
			.prepare('SELECT COUNT(*) AS n FROM xp_users WHERE guild_id = ? AND xp > ?')
			.get(guildId, row.xp) as {n: number};
		const total = this.db.prepare('SELECT COUNT(*) AS n FROM xp_users WHERE guild_id = ?').get(guildId) as {
			n: number;
		};
		return [above.n + 1, total.n];
	}

	// --- Custom commands ---

	cmdSet(guildId: string, name: string, response: string): void {
		this.db
			.prepare('INSERT OR REPLACE INTO custom_cmds (guild_id, name, response) VALUES (?, ?, ?)')
			.run(guildId, name, response);
	}

	cmdGet(guildId: string, name: string): string | null {
		const row = this.db
			.prepare('SELECT response FROM custom_cmds WHERE guild_id = ? AND name = ?')
			.get(guildId, name) as {response: string} | undefined;
		return row?.response ?? null;
	}

	cmdDelete(guildId: string, name: string): boolean {
		const result = this.db.prepare('DELETE FROM custom_cmds WHERE guild_id = ? AND name = ?').run(guildId, name);
		return Number(result.changes) > 0;
	}

	cmdList(guildId: string): string[] {
		const rows = this.db
			.prepare('SELECT name FROM custom_cmds WHERE guild_id = ? ORDER BY name ASC')
			.all(guildId) as unknown as Array<{name: string}>;
		return rows.map((row) => row.name);
	}

	// --- Loose per-guild settings (key/value; lists and dicts as JSON) ---

	kvGet(guildId: string, key: string, fallback: string | null = null): string | null {
		const row = this.db.prepare('SELECT value FROM guild_kv WHERE guild_id = ? AND key = ?').get(guildId, key) as
			| {value: string}
			| undefined;
		return row ? row.value : fallback;
	}

	kvSet(guildId: string, key: string, value: string): void {
		this.db
			.prepare('INSERT OR REPLACE INTO guild_kv (guild_id, key, value) VALUES (?, ?, ?)')
			.run(guildId, key, String(value));
	}
}
