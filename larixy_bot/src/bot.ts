// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	EmbedBuilder,
	PermissionFlags,
	type Client,
	type GuildMember,
	type GuildMemberRemoveInfo,
	type Message,
} from '@larixy/sdk';
import type {
	ChannelResponse,
	GuildBanPayload,
	GuildRoleDeletePayload,
	GuildRolePayload,
	MessageDeleteBulkPayload,
	MessageDeletePayload,
	MessageReactionPayload,
	MessageUpdatePayload,
} from '@larixy/sdk/types';
import type {Store, GuildConfig} from './db';
import type {Effects} from './effects';
import {langOf, normalizeLang, tr, type Lang} from './i18n';
import {COMMAND_PERMISSIONS, hasPermission, memberPermissions} from './permissions';
import {
	COLORS,
	NUMBER_EMOJIS,
	NATIVE_COMMANDS,
	URL_RE,
	extractMentionId,
	formatDuration,
	isId,
	levelFromXp,
	parseEmojiToken,
	parseTime,
	sleep,
	xpForLevel,
} from './utils';

/**
 * The official Larixy community bot, ported 1:1 from the Python v2
 * (bot-oficial/main.py) onto the TypeScript SDK: welcomes, autorole,
 * moderation with warnings, logs, reaction roles, polls, suggestions,
 * levels/XP, custom commands and automod, with per-guild config and
 * ES/EN i18n. The hand-rolled gateway/REST client of the Python bot
 * is gone — the SDK's Client, cache and rate-limit handling replace
 * it — and every outbound write goes through Effects so the bot can
 * run in shadow mode next to the Python one.
 */

export interface IncomingMessage {
	id: string;
	guildId: string | null;
	channelId: string;
	authorId: string;
	authorBot: boolean;
	authorUsername: string;
	content: string;
}

interface Ctx {
	guildId: string;
	channelId: string;
	authorId: string;
	args: string[];
	text: string;
	cfg: GuildConfig;
	lang: Lang;
	prefix: string;
}

type CommandHandler = (ctx: Ctx) => Promise<void>;

const DEFAULT_PREFIX = '!';

export class CommunityBot {
	readonly client: Client;
	readonly store: Store;
	readonly fx: Effects;
	private spamWindows = new Map<string, number[]>();
	private spamPunishments = new Map<string, number>();
	private permsCache = new Map<string, {at: number; perms: bigint | null}>();

	constructor(client: Client, store: Store, fx: Effects) {
		this.client = client;
		this.store = store;
		this.fx = fx;
	}

	/** The bot's own user id, once READY arrived. */
	get selfId(): string | null {
		return this.client.user?.id ?? this.client.gateway?.user?.id ?? null;
	}

	private langForGuild(guildId: string | null | undefined): Lang {
		if (!guildId) {
			return 'es';
		}
		return langOf(this.store.getConfig(String(guildId)));
	}

	/** Wire every gateway event the bot reacts to. Call before login(). */
	attach(): void {
		const gateway = this.client.gateway;
		const guard =
			<E>(name: string, handler: (event: E) => Promise<void> | void) =>
			(event: E) => {
				Promise.resolve(handler(event)).catch((error) => {
					console.error(`Error procesando el evento ${name}:`, error);
				});
			};

		this.client.on(
			'ready',
			guard('READY', () => {
				const user = this.client.user;
				console.log(`✅ Conectado como ${user?.username ?? '?'} (ID: ${user?.id ?? '?'})`);
			}),
		);
		this.client.on(
			'disconnected',
			guard('DISCONNECTED', (info: {code: number; reason: string; fatal: boolean}) => {
				console.log(
					`Gateway desconectado (código ${info.code}${info.fatal ? ', fatal' : ''}): ${info.reason || 'sin motivo'}`,
				);
			}),
		);
		this.client.on(
			'reconnecting',
			guard('RECONNECTING', (info: {attempt: number; delayMs: number}) => {
				console.log(`Reconectando al gateway en ${info.delayMs} ms (intento ${info.attempt})…`);
			}),
		);
		this.client.on(
			'resumed',
			guard('RESUMED', () => {
				console.log('Sesión reanudada correctamente.');
			}),
		);
		this.client.on(
			'guildMemberAdd',
			guard('GUILD_MEMBER_ADD', async (member: GuildMember) => {
				await this.onMemberAdd(member.guildId, member.raw.user ? String(member.raw.user.id) : '', member.raw.user?.username ?? '', member.raw.user?.bot === true);
			}),
		);
		this.client.on(
			'guildMemberRemove',
			guard('GUILD_MEMBER_REMOVE', async (info: GuildMemberRemoveInfo) => {
				const lang = this.langForGuild(info.guildId);
				await this.logEvent(
					info.guildId,
					tr(lang, 'ev_member_leave_title'),
					tr(lang, 'ev_member_leave_body', {user: info.user.id}),
					COLORS.grey,
				);
			}),
		);
		gateway.on(
			'GUILD_BAN_ADD',
			guard('GUILD_BAN_ADD', async (payload: GuildBanPayload) => {
				const lang = this.langForGuild(payload.guild_id);
				await this.logEvent(
					payload.guild_id,
					tr(lang, 'ev_ban_add_title'),
					tr(lang, 'ev_ban_add_body', {user: payload.user.id}),
					COLORS.red,
				);
			}),
		);
		gateway.on(
			'GUILD_BAN_REMOVE',
			guard('GUILD_BAN_REMOVE', async (payload: GuildBanPayload) => {
				const lang = this.langForGuild(payload.guild_id);
				await this.logEvent(
					payload.guild_id,
					tr(lang, 'ev_ban_remove_title'),
					tr(lang, 'ev_ban_remove_body', {user: payload.user.id}),
					COLORS.green,
				);
			}),
		);
		gateway.on(
			'MESSAGE_DELETE',
			guard('MESSAGE_DELETE', async (payload: MessageDeletePayload) => {
				await this.onMessageDelete(payload.guild_id ?? null, payload.channel_id, payload.id, null);
			}),
		);
		gateway.on(
			'MESSAGE_DELETE_BULK',
			guard('MESSAGE_DELETE_BULK', async (payload: MessageDeleteBulkPayload) => {
				await this.onMessageDelete(payload.guild_id ?? null, payload.channel_id, null, payload.ids);
			}),
		);
		gateway.on(
			'MESSAGE_UPDATE',
			guard('MESSAGE_UPDATE', async (payload: MessageUpdatePayload) => {
				const authorId = payload.author?.id;
				if (!authorId || !payload.guild_id) {
					return;
				}
				const lang = this.langForGuild(payload.guild_id);
				await this.logEvent(
					payload.guild_id,
					tr(lang, 'ev_msg_edit_title'),
					tr(lang, 'ev_msg_edit_body', {
						autor: authorId,
						canal: payload.channel_id,
						contenido: (typeof payload.content === 'string' ? payload.content : '').slice(0, 500),
					}),
					COLORS.yellow,
				);
			}),
		);
		gateway.on(
			'GUILD_ROLE_CREATE',
			guard('GUILD_ROLE_CREATE', async (payload: GuildRolePayload) => {
				const lang = this.langForGuild(payload.guild_id);
				await this.logEvent(
					payload.guild_id,
					tr(lang, 'ev_role_create_title'),
					tr(lang, 'ev_role_create_body', {nombre: payload.role.name ?? '?', id: payload.role.id}),
					COLORS.blue,
				);
			}),
		);
		gateway.on(
			'GUILD_ROLE_DELETE',
			guard('GUILD_ROLE_DELETE', async (payload: GuildRoleDeletePayload) => {
				const lang = this.langForGuild(payload.guild_id);
				await this.logEvent(
					payload.guild_id,
					tr(lang, 'ev_role_delete_title'),
					tr(lang, 'ev_role_delete_body', {id: payload.role_id}),
					COLORS.red,
				);
			}),
		);
		gateway.on(
			'CHANNEL_CREATE',
			guard('CHANNEL_CREATE', async (payload: ChannelResponse) => {
				if (!payload.guild_id) {
					return;
				}
				const lang = this.langForGuild(payload.guild_id);
				await this.logEvent(
					payload.guild_id,
					tr(lang, 'ev_channel_create_title'),
					tr(lang, 'ev_channel_create_body', {id: payload.id, nombre: payload.name ?? ''}),
					COLORS.blue,
				);
			}),
		);
		gateway.on(
			'CHANNEL_DELETE',
			guard('CHANNEL_DELETE', async (payload: ChannelResponse) => {
				if (!payload.guild_id) {
					return;
				}
				const lang = this.langForGuild(payload.guild_id);
				await this.logEvent(
					payload.guild_id,
					tr(lang, 'ev_channel_delete_title'),
					tr(lang, 'ev_channel_delete_body', {nombre: payload.name ?? payload.id}),
					COLORS.red,
				);
			}),
		);
		gateway.on(
			'MESSAGE_REACTION_ADD',
			guard('MESSAGE_REACTION_ADD', async (payload: MessageReactionPayload) => {
				await this.onReaction(payload, true);
			}),
		);
		gateway.on(
			'MESSAGE_REACTION_REMOVE',
			guard('MESSAGE_REACTION_REMOVE', async (payload: MessageReactionPayload) => {
				await this.onReaction(payload, false);
			}),
		);
		this.client.on(
			'messageCreate',
			guard('MESSAGE_CREATE', async (message: Message) => {
				await this.handleMessage({
					id: message.id,
					guildId: message.guildId ?? null,
					channelId: message.channelId,
					authorId: message.authorId ?? '',
					authorBot: message.raw.author?.bot === true,
					authorUsername: message.raw.author?.username ?? '',
					content: message.content,
				});
			}),
		);
	}

	// --- welcomes and autorole ---

	async onMemberAdd(guildId: string, userId: string, username: string, isBot: boolean): Promise<void> {
		if (!guildId || !userId || isBot) {
			return;
		}
		const cfg = this.store.getConfig(guildId);
		const lang = langOf(cfg);

		if (cfg.autorole_id) {
			const ok = await this.fx.addRole(guildId, userId, cfg.autorole_id, tr(lang, 'autorole_reason'));
			if (ok) {
				console.log(`Autorol aplicado a ${userId} en ${guildId}.`);
			} else {
				console.warn(
					`No se pudo aplicar el autorol a ${userId} en ${guildId} (revisa la posición del rol del bot y sus permisos).`,
				);
			}
		}

		if (cfg.welcome_enabled && cfg.welcome_channel_id) {
			const guildName = await this.guildName(guildId, lang);
			const template = cfg.welcome_message ?? tr(lang, 'welcome_default');
			const text = template
				.replaceAll('{mencion}', `<@${userId}>`)
				.replaceAll('{usuario}', username || 'nuevo miembro')
				.replaceAll('{servidor}', guildName);
			await this.fx.sendMessage(cfg.welcome_channel_id, {
				embeds: [makeEmbed(tr(lang, 'welcome_title', {username}), text, COLORS.green)],
			});
		}

		await this.logEvent(
			guildId,
			tr(lang, 'ev_member_join_title'),
			tr(lang, 'ev_member_join_body', {user: userId}),
			COLORS.green,
		);
	}

	private async onMessageDelete(
		guildId: string | null,
		channelId: string,
		messageId: string | null,
		bulkIds: string[] | null,
	): Promise<void> {
		if (!guildId) {
			return;
		}
		const lang = this.langForGuild(guildId);
		const description =
			bulkIds !== null
				? tr(lang, 'ev_msg_bulk_body', {n: bulkIds.length, canal: channelId})
				: tr(lang, 'ev_msg_delete_body', {canal: channelId, id: messageId ?? ''});
		await this.logEvent(guildId, tr(lang, 'ev_msg_delete_title'), description, COLORS.grey);
	}

	// --- logs ---

	async logEvent(guildId: string | null | undefined, title: string, description: string, color: number = COLORS.blue): Promise<void> {
		if (!guildId) {
			return;
		}
		const cfg = this.store.getConfig(String(guildId));
		if (!cfg.log_channel_id) {
			return;
		}
		await this.fx.sendMessage(cfg.log_channel_id, {embeds: [makeEmbed(title, description, color)]});
	}

	private async guildName(guildId: string, lang: Lang): Promise<string> {
		try {
			const guild = await this.client.rest.guilds.get(guildId as never);
			return guild?.name ?? tr(lang, 'the_community');
		} catch {
			return tr(lang, 'the_community');
		}
	}

	// --- message flow: automod, commands, XP ---

	async handleMessage(msg: IncomingMessage): Promise<void> {
		if (msg.authorBot) {
			return;
		}
		if (!msg.guildId) {
			return; // the bot's functions only operate inside guilds
		}
		const guildId = String(msg.guildId);
		const channelId = String(msg.channelId);
		const authorId = String(msg.authorId);
		const content = (msg.content ?? '').trim();

		const cfg = this.store.getConfig(guildId);
		const prefix = cfg.prefix || DEFAULT_PREFIX;

		// Automod watches every message (commands included). If it
		// deletes the message there is nothing else to do with it.
		if (await this.automodCheck(guildId, channelId, authorId, msg.id, content, cfg)) {
			return;
		}

		if (content.startsWith(prefix)) {
			const rest = content.slice(prefix.length).trim();
			if (!rest) {
				return;
			}
			const parts = rest.split(/\s+/);
			const cmd = parts[0].toLowerCase();
			const args = parts.slice(1);
			const text = rest.slice(parts[0].length).trim();
			const ctx: Ctx = {guildId, channelId, authorId, args, text, cfg, lang: langOf(cfg), prefix};

			const handler = this.commands().get(cmd);
			if (handler) {
				await handler(ctx);
				return;
			}
			// Custom commands are only consulted when the name is not a
			// built-in, so they can never shadow a native command.
			const response = this.store.cmdGet(guildId, cmd);
			if (response !== null) {
				const lang = langOf(cfg);
				const guildName = await this.guildName(guildId, lang);
				const textResponse = response
					.replaceAll('{mencion}', `<@${authorId}>`)
					.replaceAll('{usuario}', msg.authorUsername ?? '')
					.replaceAll('{servidor}', guildName);
				await this.fx.sendMessage(channelId, {content: textResponse});
			}
			return;
		}

		// Ordinary message: passive XP (commands give no XP).
		await this.xpCheck(guildId, channelId, authorId, cfg);
	}

	private commands(): Map<string, CommandHandler> {
		return new Map<string, CommandHandler>([
			['help', (ctx) => this.cmdHelp(ctx)],
			['ping', (ctx) => this.cmdPing(ctx)],
			['config', (ctx) => this.cmdConfig(ctx)],
			['prefix', (ctx) => this.cmdPrefix(ctx)],
			['welcome', (ctx) => this.cmdWelcome(ctx)],
			['autorole', (ctx) => this.cmdAutorole(ctx)],
			['logs', (ctx) => this.cmdLogs(ctx)],
			['warn', (ctx) => this.cmdWarn(ctx)],
			['warnings', (ctx) => this.cmdWarnings(ctx)],
			['timeout', (ctx) => this.cmdTimeout(ctx)],
			['untimeout', (ctx) => this.cmdUntimeout(ctx)],
			['kick', (ctx) => this.cmdKick(ctx)],
			['ban', (ctx) => this.cmdBan(ctx)],
			['unban', (ctx) => this.cmdUnban(ctx)],
			['purge', (ctx) => this.cmdPurge(ctx)],
			['reactionrole', (ctx) => this.cmdReactionRole(ctx)],
			['rr', (ctx) => this.cmdReactionRole(ctx)],
			['poll', (ctx) => this.cmdPoll(ctx)],
			['suggest', (ctx) => this.cmdSuggest(ctx)],
			['suggestcfg', (ctx) => this.cmdSuggestCfg(ctx)],
			['rank', (ctx) => this.cmdRank(ctx)],
			['top', (ctx) => this.cmdTop(ctx)],
			['levels', (ctx) => this.cmdLevels(ctx)],
			['levelrole', (ctx) => this.cmdLevelRole(ctx)],
			['addcmd', (ctx) => this.cmdAddCmd(ctx)],
			['delcmd', (ctx) => this.cmdDelCmd(ctx)],
			['cmds', (ctx) => this.cmdCmds(ctx)],
			['automod', (ctx) => this.cmdAutomod(ctx)],
		]);
	}

	// --- helpers for commands ---

	private async error(ctx: Ctx, text: string): Promise<void> {
		await this.fx.sendMessage(ctx.channelId, {
			embeds: [makeEmbed(tr(ctx.lang, 'notice_title'), text, COLORS.yellow)],
		});
	}

	private async ok(ctx: Ctx, title: string, text: string): Promise<void> {
		await this.fx.sendMessage(ctx.channelId, {embeds: [makeEmbed(title, text, COLORS.green)]});
	}

	private async requirePermission(ctx: Ctx, key: string): Promise<boolean> {
		const mask = COMMAND_PERMISSIONS[key];
		const perms = await memberPermissions(this.client, ctx.guildId, ctx.authorId);
		if (hasPermission(perms, mask)) {
			return true;
		}
		await this.error(ctx, tr(ctx.lang, 'no_permission'));
		return false;
	}

	/** Resolve the target mention/id, with the basic protections. */
	private async resolveTarget(ctx: Ctx, token: string): Promise<string | null> {
		const userId = extractMentionId(token);
		if (!userId) {
			await this.error(ctx, tr(ctx.lang, 'invalid_user'));
			return null;
		}
		if (this.selfId && userId === this.selfId) {
			await this.error(ctx, tr(ctx.lang, 'cannot_self'));
			return null;
		}
		try {
			const guild = await this.client.rest.guilds.get(ctx.guildId as never);
			if (guild && userId === String(guild.owner_id)) {
				await this.error(ctx, tr(ctx.lang, 'cannot_owner'));
				return null;
			}
		} catch {
			// Without the guild object the owner check is skipped.
		}
		return userId;
	}

	private kvBool(guildId: string, key: string, fallback: boolean): boolean {
		const value = this.store.kvGet(guildId, key);
		if (value === null) {
			return fallback;
		}
		return value === '1';
	}

	private kvJson<T>(guildId: string, key: string, fallback: T): T {
		const raw = this.store.kvGet(guildId, key);
		if (!raw) {
			return fallback;
		}
		try {
			const data: unknown = JSON.parse(raw);
			return (Array.isArray(data) === Array.isArray(fallback) && typeof data === typeof fallback ? data : fallback) as T;
		} catch {
			return fallback;
		}
	}

	private levelRoles(guildId: string): Record<string, string> {
		const data = this.kvJson<Record<string, unknown>>(guildId, 'level_roles', {});
		const out: Record<string, string> = {};
		for (const [key, value] of Object.entries(data)) {
			out[String(key)] = String(value);
		}
		return out;
	}

	private badwords(guildId: string): string[] {
		return this.kvJson<unknown[]>(guildId, 'badwords', []).map(String);
	}

	private async cachedPermissions(guildId: string, userId: string): Promise<bigint | null> {
		const key = `${guildId}:${userId}`;
		const now = Date.now() / 1000;
		const entry = this.permsCache.get(key);
		if (entry && now - entry.at < 120) {
			return entry.perms;
		}
		const perms = await memberPermissions(this.client, guildId, userId);
		if (perms !== null) {
			this.permsCache.set(key, {at: now, perms});
		}
		return perms;
	}

	/** Moderator for automod purposes: administrator or manage messages. */
	private async isModerator(guildId: string, userId: string): Promise<boolean> {
		const perms = await this.cachedPermissions(guildId, userId);
		if (perms === null) {
			return false;
		}
		return (perms & PermissionFlags.ADMINISTRATOR) !== 0n || (perms & PermissionFlags.MANAGE_MESSAGES) !== 0n;
	}

	// --- general commands ---

	private async cmdPing(ctx: Ctx): Promise<void> {
		await this.fx.sendMessage(ctx.channelId, {content: tr(ctx.lang, 'ping')});
	}

	private async cmdHelp(ctx: Ctx): Promise<void> {
		const p = ctx.prefix;
		const fields: Array<[string, string]> = [
			[tr(ctx.lang, 'help_sec_welcome'), tr(ctx.lang, 'help_welcome_body', {p})],
			[tr(ctx.lang, 'help_sec_autorole'), tr(ctx.lang, 'help_autorole_body', {p})],
			[tr(ctx.lang, 'help_sec_rr'), tr(ctx.lang, 'help_rr_body', {p})],
			[tr(ctx.lang, 'help_sec_logs'), tr(ctx.lang, 'help_logs_body', {p})],
			[tr(ctx.lang, 'help_sec_mod'), tr(ctx.lang, 'help_mod_body', {p})],
			[tr(ctx.lang, 'help_sec_fun'), tr(ctx.lang, 'help_fun_body', {p})],
			[tr(ctx.lang, 'help_sec_levels'), tr(ctx.lang, 'help_levels_body', {p})],
			[tr(ctx.lang, 'help_sec_custom'), tr(ctx.lang, 'help_custom_body', {p})],
			[tr(ctx.lang, 'help_sec_automod'), tr(ctx.lang, 'help_automod_body', {p})],
			[tr(ctx.lang, 'help_sec_config'), tr(ctx.lang, 'help_config_body', {p})],
		];
		await this.fx.sendMessage(ctx.channelId, {
			embeds: [makeEmbed(tr(ctx.lang, 'help_title'), tr(ctx.lang, 'help_desc'), COLORS.blue, fields)],
		});
	}

	private async cmdConfig(ctx: Ctx): Promise<void> {
		const {args, cfg, lang} = ctx;
		const p = ctx.prefix;

		// Subcommand: config lang <es|en>
		if (args.length > 0 && args[0].toLowerCase() === 'lang') {
			if (!(await this.requirePermission(ctx, 'config'))) {
				return;
			}
			const next = args.length > 1 ? normalizeLang(args[1]) : null;
			if (next === null) {
				await this.error(ctx, tr(lang, 'lang_usage', {p}));
				return;
			}
			this.store.setConfig(ctx.guildId, {lang: next});
			// The confirmation already comes out in the new language.
			await this.ok({...ctx, lang: next}, tr(next, 'lang_set_title'), tr(next, 'lang_set_body'));
			return;
		}

		const langName = lang === 'es' ? 'Español (`es`)' : 'English (`en`)';
		const fields: Array<[string, string]> = [
			[tr(lang, 'cfg_prefix'), `\`${p}\``],
			[tr(lang, 'cfg_lang'), langName],
			[
				tr(lang, 'cfg_welcome'),
				tr(lang, 'cfg_welcome_body', {
					state: tr(lang, cfg.welcome_enabled ? 'cfg_state_on' : 'cfg_state_off'),
					channel: cfg.welcome_channel_id ? `<#${cfg.welcome_channel_id}>` : tr(lang, 'cfg_not_set'),
					message: cfg.welcome_message ?? tr(lang, 'cfg_default_msg'),
				}),
			],
			[tr(lang, 'cfg_autorole'), cfg.autorole_id ? `<@&${cfg.autorole_id}>` : tr(lang, 'cfg_not_set_cap')],
			[tr(lang, 'cfg_logs'), cfg.log_channel_id ? `<#${cfg.log_channel_id}>` : tr(lang, 'cfg_not_set_cap')],
		];
		await this.fx.sendMessage(ctx.channelId, {
			embeds: [makeEmbed(tr(lang, 'config_title'), '', COLORS.blue, fields)],
		});
	}

	private async cmdPrefix(ctx: Ctx): Promise<void> {
		if (!(await this.requirePermission(ctx, 'config'))) {
			return;
		}
		if (ctx.args.length === 0 || ctx.args[0].length > 3) {
			await this.error(ctx, tr(ctx.lang, 'prefix_usage', {p: ctx.prefix}));
			return;
		}
		this.store.setConfig(ctx.guildId, {prefix: ctx.args[0]});
		await this.ok(ctx, tr(ctx.lang, 'prefix_ok_title'), tr(ctx.lang, 'prefix_ok_body', {prefix: ctx.args[0]}));
	}

	// --- welcomes ---

	private async cmdWelcome(ctx: Ctx): Promise<void> {
		const {args, cfg, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'config'))) {
			return;
		}
		if (args.length === 0) {
			await this.error(ctx, tr(lang, 'welcome_usage'));
			return;
		}
		const sub = args[0].toLowerCase();
		const rest = ctx.text.slice(args[0].length).trim();
		if (sub === 'channel') {
			const channel = args.length > 1 ? extractMentionId(args[1]) : ctx.channelId;
			if (!channel) {
				await this.error(ctx, tr(lang, 'channel_invalid'));
				return;
			}
			this.store.setConfig(ctx.guildId, {welcome_channel_id: channel, welcome_enabled: 1});
			await this.ok(
				ctx,
				tr(lang, 'welcome_configured_title'),
				tr(lang, 'welcome_configured_body', {canal: channel}),
			);
		} else if (sub === 'message') {
			if (!rest) {
				await this.error(ctx, tr(lang, 'welcome_msg_usage'));
				return;
			}
			this.store.setConfig(ctx.guildId, {welcome_message: rest});
			await this.ok(ctx, tr(lang, 'welcome_msg_saved_title'), tr(lang, 'welcome_msg_saved_body'));
		} else if (sub === 'on') {
			if (!cfg.welcome_channel_id) {
				await this.error(ctx, tr(lang, 'welcome_need_channel', {p}));
				return;
			}
			this.store.setConfig(ctx.guildId, {welcome_enabled: 1});
			await this.ok(ctx, tr(lang, 'welcome_on_title'), '');
		} else if (sub === 'off') {
			this.store.setConfig(ctx.guildId, {welcome_enabled: 0});
			await this.ok(ctx, tr(lang, 'welcome_off_title'), '');
		} else if (sub === 'test') {
			const channel = cfg.welcome_channel_id ?? ctx.channelId;
			const template = cfg.welcome_message ?? tr(lang, 'welcome_default');
			const guildName = await this.guildName(ctx.guildId, lang);
			const testUser = tr(lang, 'welcome_test_user');
			const testText = template
				.replaceAll('{mencion}', `<@${ctx.authorId}>`)
				.replaceAll('{usuario}', testUser)
				.replaceAll('{servidor}', guildName);
			await this.fx.sendMessage(channel, {
				embeds: [makeEmbed(tr(lang, 'welcome_title_test', {username: testUser}), testText, COLORS.green)],
			});
		} else {
			await this.error(ctx, tr(lang, 'unknown_subcommand', {sub, p}));
		}
	}

	// --- autorole ---

	private async cmdAutorole(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'config'))) {
			return;
		}
		if (args.length === 0) {
			await this.error(ctx, tr(lang, 'autorole_usage', {p}));
			return;
		}
		if (args[0].toLowerCase() === 'off') {
			this.store.setConfig(ctx.guildId, {autorole_id: null});
			await this.ok(ctx, tr(lang, 'autorole_off_title'), '');
			return;
		}
		let roleId = extractMentionId(args[0]);
		if (!roleId) {
			// Look it up by name among the guild's roles.
			const name = args.join(' ').toLowerCase();
			try {
				const roles = await this.client.rest.guilds.listRoles(ctx.guildId as never);
				for (const role of roles as Array<{id: string; name: string}>) {
					if (String(role.name).toLowerCase() === name) {
						roleId = String(role.id);
						break;
					}
				}
			} catch {
				// Without the role list there is no name lookup.
			}
		}
		if (!roleId) {
			await this.error(ctx, tr(lang, 'autorole_not_found'));
			return;
		}
		this.store.setConfig(ctx.guildId, {autorole_id: roleId});
		await this.ok(ctx, tr(lang, 'autorole_ok_title'), tr(lang, 'autorole_ok_body', {rol: roleId}));
	}

	// --- logs ---

	private async cmdLogs(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'config'))) {
			return;
		}
		if (args.length === 0) {
			await this.error(ctx, tr(lang, 'logs_usage'));
			return;
		}
		const sub = args[0].toLowerCase();
		if (sub === 'channel') {
			const channel = args.length > 1 ? extractMentionId(args[1]) : ctx.channelId;
			if (!channel) {
				await this.error(ctx, tr(lang, 'channel_invalid'));
				return;
			}
			this.store.setConfig(ctx.guildId, {log_channel_id: channel});
			await this.ok(ctx, tr(lang, 'logs_ok_title'), tr(lang, 'logs_ok_body', {canal: channel}));
		} else if (sub === 'off') {
			this.store.setConfig(ctx.guildId, {log_channel_id: null});
			await this.ok(ctx, tr(lang, 'logs_off_title'), '');
		} else {
			await this.error(ctx, tr(lang, 'unknown_subcommand', {sub, p}));
		}
	}

	// --- moderation ---

	private async cmdWarn(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'warn'))) {
			return;
		}
		if (args.length < 2) {
			await this.error(ctx, tr(lang, 'warn_usage', {p}));
			return;
		}
		const userId = await this.resolveTarget(ctx, args[0]);
		if (!userId) {
			return;
		}
		const reason = ctx.text.slice(args[0].length).trim() || tr(lang, 'no_reason');
		this.store.addWarning(ctx.guildId, userId, ctx.authorId, reason);
		const total = this.store.countWarnings(ctx.guildId, userId);
		await this.ok(ctx, tr(lang, 'warn_ok_title'), tr(lang, 'warn_ok_body', {user: userId, motivo: reason, total}));
		await this.logEvent(
			ctx.guildId,
			tr(lang, 'warn_log_title'),
			tr(lang, 'warn_log_body', {user: userId, mod: ctx.authorId, motivo: reason, total}),
			COLORS.yellow,
		);
	}

	private async cmdWarnings(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'warn'))) {
			return;
		}
		if (args.length === 0) {
			await this.error(ctx, tr(lang, 'warnings_usage', {p}));
			return;
		}
		const userId = extractMentionId(args[0]);
		if (!userId) {
			await this.error(ctx, tr(lang, 'invalid_user'));
			return;
		}
		if (args.length > 1 && args[1].toLowerCase() === 'clear') {
			const n = this.store.clearWarnings(ctx.guildId, userId);
			await this.ok(ctx, tr(lang, 'warnings_cleared_title'), tr(lang, 'warnings_cleared_body', {n, user: userId}));
			return;
		}
		const warnings = this.store.getWarnings(ctx.guildId, userId);
		if (warnings.length === 0) {
			await this.ok(ctx, tr(lang, 'warnings_title'), tr(lang, 'warnings_empty_body', {user: userId}));
			return;
		}
		const by = tr(lang, 'warnings_by');
		const lines = warnings.map(
			(warning, i) => `**${i + 1}.** ${warning.created_at.slice(0, 10)} — ${warning.reason} (${by} <@${warning.moderator_id}>)`,
		);
		await this.fx.sendMessage(ctx.channelId, {
			embeds: [
				makeEmbed(
					tr(lang, 'warnings_list_title'),
					(tr(lang, 'warnings_list_head', {user: userId}) + '\n\n' + lines.join('\n')).slice(0, 1800),
					COLORS.yellow,
				),
			],
		});
	}

	private async cmdTimeout(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'timeout'))) {
			return;
		}
		if (args.length < 2) {
			await this.error(ctx, tr(lang, 'timeout_usage', {p}));
			return;
		}
		const userId = await this.resolveTarget(ctx, args[0]);
		if (!userId) {
			return;
		}
		const seconds = parseTime(args[1]);
		if (!seconds || seconds < 10) {
			await this.error(ctx, tr(lang, 'timeout_invalid'));
			return;
		}
		if (seconds > 28 * 86400) {
			await this.error(ctx, tr(lang, 'timeout_max'));
			return;
		}
		const reason = ctx.text.slice(args[0].length + args[1].length + 1).trim() || tr(lang, 'no_reason');
		const duration = formatDuration(seconds, lang);
		const until = new Date(Date.now() + seconds * 1000);
		if (await this.fx.setTimeout(ctx.guildId, userId, until.toISOString(), reason)) {
			await this.ok(
				ctx,
				tr(lang, 'timeout_ok_title'),
				tr(lang, 'timeout_ok_body', {user: userId, duracion: duration, motivo: reason}),
			);
			await this.logEvent(
				ctx.guildId,
				tr(lang, 'timeout_log_title'),
				tr(lang, 'timeout_log_body', {user: userId, mod: ctx.authorId, duracion: duration, motivo: reason}),
				COLORS.yellow,
			);
		} else {
			await this.error(ctx, tr(lang, 'timeout_fail'));
		}
	}

	private async cmdUntimeout(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'timeout'))) {
			return;
		}
		if (args.length === 0) {
			await this.error(ctx, tr(lang, 'untimeout_usage', {p}));
			return;
		}
		const userId = await this.resolveTarget(ctx, args[0]);
		if (!userId) {
			return;
		}
		if (await this.fx.setTimeout(ctx.guildId, userId, null, tr(lang, 'untimeout_reason'))) {
			await this.ok(ctx, tr(lang, 'untimeout_ok_title'), tr(lang, 'untimeout_ok_body', {user: userId}));
			await this.logEvent(
				ctx.guildId,
				tr(lang, 'untimeout_log_title'),
				tr(lang, 'untimeout_log_body', {user: userId, mod: ctx.authorId}),
				COLORS.green,
			);
		} else {
			await this.error(ctx, tr(lang, 'untimeout_fail'));
		}
	}

	private async cmdKick(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'kick'))) {
			return;
		}
		if (args.length === 0) {
			await this.error(ctx, tr(lang, 'kick_usage', {p}));
			return;
		}
		const userId = await this.resolveTarget(ctx, args[0]);
		if (!userId) {
			return;
		}
		const reason = ctx.text.slice(args[0].length).trim() || tr(lang, 'no_reason');
		if (await this.fx.kick(ctx.guildId, userId, reason)) {
			await this.ok(ctx, tr(lang, 'kick_ok_title'), tr(lang, 'kick_ok_body', {user: userId, motivo: reason}));
			await this.logEvent(
				ctx.guildId,
				tr(lang, 'kick_log_title'),
				tr(lang, 'kick_log_body', {user: userId, mod: ctx.authorId, motivo: reason}),
				COLORS.red,
			);
		} else {
			await this.error(ctx, tr(lang, 'kick_fail'));
		}
	}

	private async cmdBan(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'ban'))) {
			return;
		}
		if (args.length === 0) {
			await this.error(ctx, tr(lang, 'ban_usage', {p}));
			return;
		}
		const userId = await this.resolveTarget(ctx, args[0]);
		if (!userId) {
			return;
		}
		const reason = ctx.text.slice(args[0].length).trim() || tr(lang, 'no_reason');
		if (await this.fx.ban(ctx.guildId, userId, reason)) {
			await this.ok(ctx, tr(lang, 'ban_ok_title'), tr(lang, 'ban_ok_body', {user: userId, motivo: reason}));
			await this.logEvent(
				ctx.guildId,
				tr(lang, 'ban_log_title'),
				tr(lang, 'ban_log_body', {user: userId, mod: ctx.authorId, motivo: reason}),
				COLORS.red,
			);
		} else {
			await this.error(ctx, tr(lang, 'ban_fail'));
		}
	}

	private async cmdUnban(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'ban'))) {
			return;
		}
		if (args.length === 0 || !isId(args[0])) {
			await this.error(ctx, tr(lang, 'unban_usage', {p}));
			return;
		}
		if (await this.fx.unban(ctx.guildId, args[0], tr(lang, 'unban_reason'))) {
			await this.ok(ctx, tr(lang, 'unban_ok_title'), tr(lang, 'unban_ok_body', {id: args[0]}));
			await this.logEvent(
				ctx.guildId,
				tr(lang, 'unban_log_title'),
				tr(lang, 'unban_log_body', {id: args[0], mod: ctx.authorId}),
				COLORS.green,
			);
		} else {
			await this.error(ctx, tr(lang, 'unban_fail'));
		}
	}

	private async cmdPurge(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'purge'))) {
			return;
		}
		if (args.length === 0 || !/^\d+$/.test(args[0])) {
			await this.error(ctx, tr(lang, 'purge_usage', {p}));
			return;
		}
		const amount = Math.max(1, Math.min(100, Number.parseInt(args[0], 10)));
		let ids: string[] = [];
		try {
			const messages = await this.client.rest.messages.list(ctx.channelId as never, {limit: String(amount)});
			ids = (messages as Array<{id: string}>).map((message) => String(message.id)).filter(Boolean);
		} catch {
			ids = [];
		}
		if (ids.length === 0) {
			await this.error(ctx, tr(lang, 'purge_none'));
			return;
		}
		if (await this.fx.bulkDelete(ctx.channelId, ids)) {
			await this.logEvent(
				ctx.guildId,
				tr(lang, 'purge_log_title'),
				tr(lang, 'purge_log_body', {n: ids.length, canal: ctx.channelId, mod: ctx.authorId}),
				COLORS.grey,
			);
			console.log(`Purga de ${ids.length} mensajes en el canal ${ctx.channelId} por ${ctx.authorId}.`);
		} else {
			await this.error(ctx, tr(lang, 'purge_fail'));
		}
	}

	// --- reaction roles ---

	/** MESSAGE_REACTION_ADD/REMOVE on a panel: grant or remove the role. Silent by design. */
	async onReaction(payload: MessageReactionPayload, add: boolean): Promise<void> {
		const userId = String(payload.user_id ?? '');
		const messageId = String(payload.message_id ?? '');
		if (!userId || !messageId) {
			return;
		}
		if (this.selfId && userId === this.selfId) {
			return; // the bot's own seeded reactions do not count
		}
		// The typed partial member carries no user object; read it
		// defensively like the Python bot did, in case the payload
		// includes it at runtime.
		const memberUser = (payload.member as {user?: {bot?: boolean}} | undefined)?.user;
		if (memberUser?.bot) {
			return; // other bots get no reaction roles
		}
		const panel = this.store.rrGetPanel(messageId);
		if (!panel) {
			return; // not a panel: an ordinary reaction, not the bot's business
		}
		const emoji = payload.emoji ?? {};
		const key = emoji.id ? String(emoji.id) : String(emoji.name ?? '');
		if (!key) {
			return;
		}
		const roleId = this.store.rrGetBinding(messageId, key);
		if (!roleId) {
			return;
		}
		const guildId = String(payload.guild_id ?? panel.guild_id);
		const lang = this.langForGuild(guildId);
		const ok = add
			? await this.fx.addRole(guildId, userId, roleId, tr(lang, 'rr_reason'))
			: await this.fx.removeRole(guildId, userId, roleId, tr(lang, 'rr_reason'));
		if (!ok) {
			console.warn(
				`RR: no se pudo ${add ? 'dar' : 'quitar'} el rol ${roleId} a ${userId} en ${guildId} (¿rol eliminado o sin permisos?).`,
			);
		}
	}

	private async cmdReactionRole(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'config'))) {
			return;
		}
		if (args.length === 0) {
			await this.error(ctx, tr(lang, 'rr_usage', {p}));
			return;
		}
		const sub = args[0].toLowerCase();
		const rest = ctx.text.slice(args[0].length).trim();

		if (sub === 'panel') {
			const parts = rest.split('|').map((part) => part.trim());
			if (parts.length < 3 || !parts[1]) {
				await this.error(ctx, tr(lang, 'rr_usage', {p}));
				return;
			}
			const channel = extractMentionId(parts[0]);
			if (!channel) {
				await this.error(ctx, tr(lang, 'channel_invalid'));
				return;
			}
			const title = parts[1].slice(0, 200);
			const pairs: Array<[string, string, string, string]> = [];
			for (const chunk of parts.slice(2).join('|').split(',')) {
				const tokens = chunk.trim().split(/\s+/).filter(Boolean);
				if (tokens.length === 0) {
					continue;
				}
				if (tokens.length !== 2) {
					await this.error(ctx, tr(lang, 'rr_pair_invalid'));
					return;
				}
				const roleId = extractMentionId(tokens[1]);
				if (!roleId) {
					await this.error(ctx, tr(lang, 'rr_pair_invalid'));
					return;
				}
				const [key, display, restParam] = parseEmojiToken(tokens[0]);
				pairs.push([key, display, restParam, roleId]);
			}
			if (pairs.length === 0 || pairs.length > 20) {
				await this.error(ctx, tr(lang, 'rr_pair_invalid'));
				return;
			}
			const lines = pairs.map(([, display, , roleId]) => `${display} → <@&${roleId}>`);
			const message = await this.fx.sendMessage(channel, {
				embeds: [makeEmbed(title, lines.join('\n'), COLORS.blue, undefined, tr(lang, 'rr_panel_footer'))],
			});
			if (!message?.id) {
				await this.error(ctx, tr(lang, 'rr_send_fail'));
				return;
			}
			const messageId = String(message.id);
			this.store.rrCreatePanel(ctx.guildId, channel, messageId, title);
			for (const [key, display, restParam, roleId] of pairs) {
				this.store.rrSetBinding(messageId, key, display, roleId);
				if (!(await this.fx.addReaction(channel, messageId, restParam))) {
					console.warn(`RR: no se pudo sembrar la reacción ${display} en el panel ${messageId}.`);
				}
				await sleep(300);
			}
			await this.ok(
				ctx,
				tr(lang, 'rr_created_title'),
				tr(lang, 'rr_created_body', {canal: channel, n: pairs.length, id: messageId}),
			);
			return;
		}

		if (sub === 'list') {
			const panels = this.store.rrListPanels(ctx.guildId);
			if (panels.length === 0) {
				await this.ok(ctx, tr(lang, 'rr_list_title'), tr(lang, 'rr_list_empty', {p}));
				return;
			}
			const lines = panels.map((panel) => {
				const n = this.store.rrListBindings(panel.message_id).length;
				return `• <#${panel.channel_id}> — **${panel.title}** (\`${panel.message_id}\`) · ${n} roles`;
			});
			await this.fx.sendMessage(ctx.channelId, {
				embeds: [makeEmbed(tr(lang, 'rr_list_title'), lines.join('\n').slice(0, 1900), COLORS.blue)],
			});
			return;
		}

		if (sub === 'bind' || sub === 'unbind' || sub === 'remove') {
			if (args.length < 2 || !isId(args[1])) {
				await this.error(ctx, tr(lang, 'rr_usage', {p}));
				return;
			}
			const messageId = args[1];
			const panel = this.store.rrGetPanel(messageId);
			if (!panel || panel.guild_id !== ctx.guildId) {
				await this.error(ctx, tr(lang, 'rr_not_found'));
				return;
			}
			if (sub === 'bind') {
				if (args.length < 4) {
					await this.error(ctx, tr(lang, 'rr_usage', {p}));
					return;
				}
				const roleId = extractMentionId(args[3]);
				if (!roleId) {
					await this.error(ctx, tr(lang, 'rr_pair_invalid'));
					return;
				}
				const [key, display, restParam] = parseEmojiToken(args[2]);
				this.store.rrSetBinding(messageId, key, display, roleId);
				await this.fx.addReaction(panel.channel_id, messageId, restParam);
				await this.ok(
					ctx,
					tr(lang, 'rr_bind_ok_title'),
					tr(lang, 'rr_bind_ok_body', {emoji: display, rol: roleId, id: messageId}),
				);
				return;
			}
			if (sub === 'unbind') {
				if (args.length < 3) {
					await this.error(ctx, tr(lang, 'rr_usage', {p}));
					return;
				}
				const [key, display, restParam] = parseEmojiToken(args[2]);
				this.store.rrRemoveBinding(messageId, key);
				await this.fx.removeReaction(panel.channel_id, messageId, restParam);
				await this.ok(
					ctx,
					tr(lang, 'rr_unbind_ok_title'),
					tr(lang, 'rr_unbind_ok_body', {emoji: display, id: messageId}),
				);
				return;
			}
			// remove: the panel message and its record are deleted.
			await this.fx.deleteMessage(panel.channel_id, messageId);
			this.store.rrDeletePanel(messageId);
			await this.ok(ctx, tr(lang, 'rr_removed_title'), tr(lang, 'rr_removed_body', {id: messageId}));
			return;
		}

		await this.error(ctx, tr(lang, 'unknown_subcommand', {sub, p}));
	}

	// --- polls and suggestions ---

	private async cmdPoll(ctx: Ctx): Promise<void> {
		const {lang} = ctx;
		const p = ctx.prefix;
		const parts = ctx.text
			.split('|')
			.map((part) => part.trim())
			.filter(Boolean);
		if (parts.length < 3 || parts.length > 11) {
			await this.error(ctx, tr(lang, 'poll_usage', {p}));
			return;
		}
		const [question, ...options] = parts;
		const lines = options.map((option, i) => `${NUMBER_EMOJIS[i]} ${option}`);
		const message = await this.fx.sendMessage(ctx.channelId, {
			embeds: [makeEmbed(`📊 ${question.slice(0, 200)}`, lines.join('\n'), COLORS.blue, undefined, tr(lang, 'poll_footer'))],
		});
		if (!message?.id) {
			return;
		}
		const messageId = String(message.id);
		for (let i = 0; i < options.length; i++) {
			await this.fx.addReaction(ctx.channelId, messageId, NUMBER_EMOJIS[i]);
			await sleep(300);
		}
	}

	private async cmdSuggest(ctx: Ctx): Promise<void> {
		const {lang} = ctx;
		const p = ctx.prefix;
		if (!ctx.text) {
			await this.error(ctx, tr(lang, 'suggest_usage', {p}));
			return;
		}
		const target = this.store.kvGet(ctx.guildId, 'suggest_channel_id') || ctx.channelId;
		const message = await this.fx.sendMessage(target, {
			embeds: [
				makeEmbed(
					tr(lang, 'suggest_title'),
					tr(lang, 'suggest_body', {user: ctx.authorId, texto: ctx.text.slice(0, 1500)}),
					COLORS.blue,
				),
			],
		});
		if (!message?.id) {
			return;
		}
		const messageId = String(message.id);
		await this.fx.addReaction(target, messageId, '✅');
		await sleep(300);
		await this.fx.addReaction(target, messageId, '❌');
		if (target !== ctx.channelId) {
			await this.ok(ctx, tr(lang, 'suggest_sent_title'), tr(lang, 'suggest_sent_body', {canal: target}));
		}
	}

	private async cmdSuggestCfg(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'config'))) {
			return;
		}
		if (args.length === 0) {
			await this.error(ctx, tr(lang, 'suggestcfg_usage', {p}));
			return;
		}
		const sub = args[0].toLowerCase();
		if (sub === 'channel') {
			const channel = args.length > 1 ? extractMentionId(args[1]) : ctx.channelId;
			if (!channel) {
				await this.error(ctx, tr(lang, 'channel_invalid'));
				return;
			}
			this.store.kvSet(ctx.guildId, 'suggest_channel_id', channel);
			await this.ok(ctx, tr(lang, 'suggestcfg_ok_title'), tr(lang, 'suggestcfg_ok_body', {canal: channel}));
		} else if (sub === 'off') {
			this.store.kvSet(ctx.guildId, 'suggest_channel_id', '');
			await this.ok(ctx, tr(lang, 'suggestcfg_off_title'), tr(lang, 'suggestcfg_off_body'));
		} else {
			await this.error(ctx, tr(lang, 'unknown_subcommand', {sub, p}));
		}
	}

	// --- levels and XP ---

	/** Passive XP per message: 15–25 XP with a 60 s cooldown. Curve: level L needs 100·L² accumulated XP. */
	private async xpCheck(guildId: string, channelId: string, authorId: string, cfg: GuildConfig): Promise<void> {
		if (!this.kvBool(guildId, 'levels_enabled', true)) {
			return;
		}
		const row = this.store.xpGet(guildId, authorId);
		const now = Date.now() / 1000;
		if (row && now - row.last_xp_at < 60) {
			return;
		}
		const previousLevel = row ? levelFromXp(row.xp) : 0;
		const amount = 15 + Math.floor(Math.random() * 11);
		const updated = this.store.xpAdd(guildId, authorId, amount, now);
		const newLevel = levelFromXp(updated.xp);
		if (newLevel <= previousLevel) {
			return;
		}
		const lang = langOf(cfg);
		const roleId = this.levelRoles(guildId)[String(newLevel)];
		if (roleId) {
			if (!(await this.fx.addRole(guildId, authorId, roleId, tr(lang, 'levelrole_reason')))) {
				console.warn(`Niveles: no se pudo dar el rol ${roleId} a ${authorId} en ${guildId} al llegar al nivel ${newLevel}.`);
			}
		}
		if (this.kvBool(guildId, 'levels_announce', true)) {
			await this.fx.sendMessage(channelId, {content: tr(lang, 'level_up', {user: authorId, nivel: newLevel})});
		}
	}

	private async cmdRank(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		let target = ctx.authorId;
		if (args.length > 0) {
			const userId = extractMentionId(args[0]);
			if (!userId) {
				await this.error(ctx, tr(lang, 'invalid_user'));
				return;
			}
			target = userId;
		}
		const row = this.store.xpGet(ctx.guildId, target);
		if (!row) {
			await this.ok(ctx, tr(lang, 'rank_title'), tr(lang, 'rank_no_xp', {user: target}));
			return;
		}
		const xp = row.xp;
		const level = levelFromXp(xp);
		const position = this.store.xpPosition(ctx.guildId, target);
		const fields: Array<[string, string]> = [
			[tr(lang, 'rank_level'), String(level)],
			[tr(lang, 'rank_xp'), String(xp)],
			[
				tr(lang, 'rank_progress'),
				tr(lang, 'rank_progress_body', {
					en_nivel: xp - xpForLevel(level),
					del_nivel: xpForLevel(level + 1) - xpForLevel(level),
					siguiente: level + 1,
				}),
			],
			[
				tr(lang, 'rank_position'),
				position ? tr(lang, 'rank_position_body', {pos: position[0], total: position[1]}) : '—',
			],
		];
		await this.fx.sendMessage(ctx.channelId, {
			embeds: [makeEmbed(tr(lang, 'rank_title'), `<@${target}>`, COLORS.blue, fields)],
		});
	}

	private async cmdTop(ctx: Ctx): Promise<void> {
		const {lang} = ctx;
		const rows = this.store.xpTop(ctx.guildId, 10);
		if (rows.length === 0) {
			await this.ok(ctx, tr(lang, 'top_title'), tr(lang, 'top_empty'));
			return;
		}
		const levelText = tr(lang, 'rank_level');
		const lines = rows.map(
			(row, i) => `**${i + 1}.** <@${row.user_id}> — ${levelText} ${levelFromXp(row.xp)} · ${row.xp} XP`,
		);
		await this.fx.sendMessage(ctx.channelId, {
			embeds: [makeEmbed(tr(lang, 'top_title'), lines.join('\n'), COLORS.blue)],
		});
	}

	private async cmdLevels(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (args.length === 0) {
			const enabled = this.kvBool(ctx.guildId, 'levels_enabled', true);
			const announce = this.kvBool(ctx.guildId, 'levels_announce', true);
			await this.ok(
				ctx,
				tr(lang, 'levels_status_title'),
				tr(lang, 'levels_status_body', {
					state: tr(lang, enabled ? 'state_on' : 'state_off'),
					announce: tr(lang, announce ? 'state_on' : 'state_off'),
					nroles: Object.keys(this.levelRoles(ctx.guildId)).length,
				}),
			);
			return;
		}
		if (!(await this.requirePermission(ctx, 'config'))) {
			return;
		}
		const sub = args[0].toLowerCase();
		if (sub === 'on') {
			this.store.kvSet(ctx.guildId, 'levels_enabled', '1');
			await this.ok(ctx, tr(lang, 'levels_on_title'), '');
		} else if (sub === 'off') {
			this.store.kvSet(ctx.guildId, 'levels_enabled', '0');
			await this.ok(ctx, tr(lang, 'levels_off_title'), '');
		} else if (sub === 'announce') {
			if (args.length < 2 || !['on', 'off'].includes(args[1].toLowerCase())) {
				await this.error(ctx, tr(lang, 'levels_usage', {p}));
				return;
			}
			const active = args[1].toLowerCase() === 'on';
			this.store.kvSet(ctx.guildId, 'levels_announce', active ? '1' : '0');
			await this.ok(ctx, tr(lang, active ? 'levels_announce_on_title' : 'levels_announce_off_title'), '');
		} else {
			await this.error(ctx, tr(lang, 'unknown_subcommand', {sub, p}));
		}
	}

	private async cmdLevelRole(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'config'))) {
			return;
		}
		if (args.length === 0) {
			await this.error(ctx, tr(lang, 'levelrole_usage', {p}));
			return;
		}
		const sub = args[0].toLowerCase();
		const roles = this.levelRoles(ctx.guildId);
		if (sub === 'list') {
			if (Object.keys(roles).length === 0) {
				await this.ok(ctx, tr(lang, 'levelrole_list_title'), tr(lang, 'levelrole_list_empty'));
				return;
			}
			const lines = Object.keys(roles)
				.sort((a, b) => Number(a) - Number(b))
				.map((level) => `• **${level}** → <@&${roles[level]}>`);
			await this.fx.sendMessage(ctx.channelId, {
				embeds: [makeEmbed(tr(lang, 'levelrole_list_title'), lines.join('\n').slice(0, 1900), COLORS.blue)],
			});
			return;
		}
		if (sub === 'remove') {
			if (args.length < 2 || !/^\d+$/.test(args[1])) {
				await this.error(ctx, tr(lang, 'levelrole_usage', {p}));
				return;
			}
			delete roles[args[1]];
			this.store.kvSet(ctx.guildId, 'level_roles', JSON.stringify(roles));
			await this.ok(ctx, tr(lang, 'levelrole_removed_title'), tr(lang, 'levelrole_removed_body', {nivel: args[1]}));
			return;
		}
		if (!/^\d+$/.test(args[0]) || args.length < 2) {
			await this.error(ctx, tr(lang, 'levelrole_usage', {p}));
			return;
		}
		const level = Number.parseInt(args[0], 10);
		if (level < 1 || level > 1000) {
			await this.error(ctx, tr(lang, 'levelrole_usage', {p}));
			return;
		}
		const roleId = extractMentionId(args[1]);
		if (!roleId) {
			await this.error(ctx, tr(lang, 'role_invalid'));
			return;
		}
		roles[String(level)] = roleId;
		this.store.kvSet(ctx.guildId, 'level_roles', JSON.stringify(roles));
		await this.ok(ctx, tr(lang, 'levelrole_ok_title'), tr(lang, 'levelrole_ok_body', {nivel: level, rol: roleId}));
	}

	// --- custom commands ---

	private async cmdAddCmd(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'config'))) {
			return;
		}
		if (args.length < 1) {
			await this.error(ctx, tr(lang, 'addcmd_usage', {p}));
			return;
		}
		const name = args[0].toLowerCase();
		const response = ctx.text.slice(args[0].length).trim();
		if (!response) {
			await this.error(ctx, tr(lang, 'addcmd_usage', {p}));
			return;
		}
		if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(name)) {
			await this.error(ctx, tr(lang, 'addcmd_invalid_name'));
			return;
		}
		if (NATIVE_COMMANDS.has(name)) {
			await this.error(ctx, tr(lang, 'addcmd_native', {nombre: name}));
			return;
		}
		this.store.cmdSet(ctx.guildId, name, response.slice(0, 1900));
		await this.ok(ctx, tr(lang, 'addcmd_ok_title'), tr(lang, 'addcmd_ok_body', {p, nombre: name}));
	}

	private async cmdDelCmd(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'config'))) {
			return;
		}
		if (args.length === 0) {
			await this.error(ctx, tr(lang, 'delcmd_usage', {p}));
			return;
		}
		const name = args[0].toLowerCase();
		if (this.store.cmdDelete(ctx.guildId, name)) {
			await this.ok(ctx, tr(lang, 'delcmd_ok_title'), '');
		} else {
			await this.error(ctx, tr(lang, 'delcmd_not_found', {nombre: name}));
		}
	}

	private async cmdCmds(ctx: Ctx): Promise<void> {
		const {lang} = ctx;
		const p = ctx.prefix;
		const names = this.store.cmdList(ctx.guildId);
		if (names.length === 0) {
			await this.ok(ctx, tr(lang, 'cmds_title'), tr(lang, 'cmds_empty'));
			return;
		}
		const lines = names.map((name) => `\`${p}${name}\``);
		await this.fx.sendMessage(ctx.channelId, {
			embeds: [makeEmbed(tr(lang, 'cmds_title'), lines.join(' · ').slice(0, 1900), COLORS.blue)],
		});
	}

	// --- automod ---

	/** Inspect a message; true when the automod deleted it. Moderators are exempt from all three modules. */
	private async automodCheck(
		guildId: string,
		channelId: string,
		authorId: string,
		messageId: string,
		content: string,
		cfg: GuildConfig,
	): Promise<boolean> {
		if (!this.kvBool(guildId, 'automod_enabled', false)) {
			return false;
		}
		if (await this.isModerator(guildId, authorId)) {
			return false;
		}
		const lang = langOf(cfg);

		if (this.kvBool(guildId, 'automod_spam', false)) {
			if (await this.automodSpam(guildId, channelId, authorId, messageId, lang)) {
				return true;
			}
		}

		const words = this.badwords(guildId);
		if (words.length > 0 && content) {
			const hit = badwordHit(content, words);
			if (hit) {
				await this.fx.deleteMessage(channelId, messageId);
				this.store.addWarning(guildId, authorId, this.selfId ?? 'automod', tr(lang, 'automod_warn_reason', {palabra: hit}));
				const total = this.store.countWarnings(guildId, authorId);
				await this.fx.sendMessage(channelId, {
					content: tr(lang, 'automod_notice_badword', {user: authorId, total}),
				});
				await this.logEvent(
					guildId,
					tr(lang, 'automod_log_badword_title'),
					tr(lang, 'automod_log_badword_body', {user: authorId, canal: channelId, palabra: hit, total}),
					COLORS.yellow,
				);
				return true;
			}
		}

		if (this.kvBool(guildId, 'automod_links', false) && content && URL_RE.test(content)) {
			await this.fx.deleteMessage(channelId, messageId);
			await this.logEvent(
				guildId,
				tr(lang, 'automod_log_link_title'),
				tr(lang, 'automod_log_link_body', {user: authorId, canal: channelId}),
				COLORS.yellow,
			);
			return true;
		}
		return false;
	}

	/** In-memory window: more than 5 messages in 5 s is spam. Deletes the excess and applies a 60 s timeout (with a cooldown). */
	private async automodSpam(
		guildId: string,
		channelId: string,
		authorId: string,
		messageId: string,
		lang: Lang,
	): Promise<boolean> {
		const key = `${guildId}:${authorId}`;
		const now = performance.now() / 1000;
		const window = (this.spamWindows.get(key) ?? []).filter((t) => now - t < 5.0);
		window.push(now);
		this.spamWindows.set(key, window);
		if (window.length <= 5) {
			return false;
		}
		await this.fx.deleteMessage(channelId, messageId);
		if ((this.spamPunishments.get(key) ?? 0) <= now) {
			this.spamPunishments.set(key, now + 65.0);
			this.spamWindows.set(key, []);
			const until = new Date(Date.now() + 60_000);
			if (await this.fx.setTimeout(guildId, authorId, until.toISOString(), tr(lang, 'automod_timeout_reason'))) {
				await this.logEvent(
					guildId,
					tr(lang, 'automod_log_spam_title'),
					tr(lang, 'automod_log_spam_body', {user: authorId, canal: channelId}),
					COLORS.yellow,
				);
			}
		}
		return true;
	}

	private async cmdAutomod(ctx: Ctx): Promise<void> {
		const {args, lang} = ctx;
		const p = ctx.prefix;
		if (!(await this.requirePermission(ctx, 'config'))) {
			return;
		}
		const state = (key: string): string => tr(lang, this.kvBool(ctx.guildId, key, false) ? 'state_on' : 'state_off');

		if (args.length === 0) {
			await this.ok(
				ctx,
				tr(lang, 'automod_status_title'),
				tr(lang, 'automod_status_body', {
					master: state('automod_enabled'),
					links: state('automod_links'),
					spam: state('automod_spam'),
					n: this.badwords(ctx.guildId).length,
				}),
			);
			return;
		}
		const sub = args[0].toLowerCase();
		if (sub === 'on' || sub === 'off') {
			const active = sub === 'on';
			this.store.kvSet(ctx.guildId, 'automod_enabled', active ? '1' : '0');
			await this.ok(ctx, tr(lang, active ? 'automod_on_title' : 'automod_off_title'), '');
			return;
		}
		if (sub === 'links' || sub === 'spam') {
			if (args.length < 2 || !['on', 'off'].includes(args[1].toLowerCase())) {
				await this.error(ctx, tr(lang, 'automod_usage', {p}));
				return;
			}
			const active = args[1].toLowerCase() === 'on';
			this.store.kvSet(ctx.guildId, `automod_${sub}`, active ? '1' : '0');
			await this.ok(ctx, tr(lang, active ? `automod_${sub}_on_title` : `automod_${sub}_off_title`), '');
			return;
		}
		if (sub === 'badwords') {
			if (args.length < 2) {
				await this.error(ctx, tr(lang, 'badwords_usage', {p}));
				return;
			}
			const action = args[1].toLowerCase();
			let words = this.badwords(ctx.guildId);
			if (action === 'list') {
				if (words.length === 0) {
					await this.ok(ctx, tr(lang, 'badwords_list_title'), tr(lang, 'badwords_empty'));
					return;
				}
				const list = words.map((word) => `\`${word}\``).join(', ');
				await this.fx.sendMessage(ctx.channelId, {
					embeds: [makeEmbed(tr(lang, 'badwords_list_title'), list.slice(0, 1900), COLORS.blue)],
				});
				return;
			}
			if (action === 'add' || action === 'remove') {
				const fresh = args.slice(2).map((word) => word.toLowerCase());
				if (fresh.length === 0) {
					await this.error(ctx, tr(lang, 'badwords_usage', {p}));
					return;
				}
				let title: string;
				let bodyKey: string;
				if (action === 'add') {
					for (const word of fresh) {
						if (!words.includes(word)) {
							words.push(word);
						}
					}
					title = tr(lang, 'badwords_added_title');
					bodyKey = 'badwords_added_body';
				} else {
					words = words.filter((word) => !fresh.includes(word));
					title = tr(lang, 'badwords_removed_title');
					bodyKey = 'badwords_removed_body';
				}
				this.store.kvSet(ctx.guildId, 'badwords', JSON.stringify(words));
				const list = words.map((word) => `\`${word}\``).join(', ') || tr(lang, 'badwords_empty');
				await this.ok(ctx, title, tr(lang, bodyKey, {lista: list}));
				return;
			}
			await this.error(ctx, tr(lang, 'unknown_subcommand', {sub: action, p}));
			return;
		}
		await this.error(ctx, tr(lang, 'unknown_subcommand', {sub, p}));
	}
}

/** Whole-word, case-insensitive badword match (avoids Scunthorpe-style false positives). */
export function badwordHit(content: string, words: string[]): string | null {
	const text = content.toLowerCase();
	for (const word of words) {
		const wanted = String(word).toLowerCase().trim();
		if (wanted && new RegExp(`(?<!\\w)${escapeRegExp(wanted)}(?!\\w)`).test(text)) {
			return wanted;
		}
	}
	return null;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Build a simple embed (the API accepts embeds when creating messages). */
export function makeEmbed(
	title: string,
	description = '',
	color: number = COLORS.blue,
	fields?: Array<[string, string]>,
	footer?: string,
): ReturnType<EmbedBuilder['toJSON']> {
	const builder = new EmbedBuilder().setTitle(title).setColor(color).setTimestamp(new Date());
	if (description) {
		builder.setDescription(description);
	}
	if (fields) {
		builder.addFields(...fields.map(([name, value]) => ({name, value, inline: false})));
	}
	if (footer) {
		builder.setFooter({text: footer});
	}
	return builder.toJSON();
}
