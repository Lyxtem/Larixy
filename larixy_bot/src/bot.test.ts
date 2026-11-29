// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Client} from '@larixy/sdk';
import {describe, expect, it} from 'vitest';
import {CommunityBot, badwordHit, type IncomingMessage} from './bot';
import {Store} from './db';
import {ShadowEffects} from './effects';
import {STRINGS, normalizeLang, tr} from './i18n';
import {extractMentionId, formatDuration, levelFromXp, parseEmojiToken, parseTime, xpForLevel} from './utils';

const GUILD = '1000';
const CHANNEL = '2000';
const ADMIN = '3001';
const USER = '3002';

function fakeClient(): Client {
	const guilds = {
		get: async () => ({id: GUILD, name: 'Comunidad', owner_id: '3999'}),
		getMember: async (_guildId: string, userId: string) => ({
			user: {id: userId},
			roles: [],
			permissions: userId === ADMIN ? '8' : '0',
		}),
		listRoles: async () => [{id: GUILD, name: '@everyone', permissions: '0'}],
	};
	const messages = {list: async () => []};
	return {rest: {guilds, messages}} as unknown as Client;
}

function makeBot() {
	const store = new Store(':memory:');
	const fx = new ShadowEffects();
	const bot = new CommunityBot(fakeClient(), store, fx);
	return {store, fx, bot};
}

function msg(overrides: Partial<IncomingMessage>): IncomingMessage {
	return {
		id: 'm1',
		guildId: GUILD,
		channelId: CHANNEL,
		authorId: USER,
		authorBot: false,
		authorUsername: 'usuario',
		content: '',
		...overrides,
	};
}

describe('i18n', () => {
	it('keeps es/en key parity at 242 keys', () => {
		expect(Object.keys(STRINGS.es).length).toBe(242);
		expect(Object.keys(STRINGS.en).length).toBe(242);
		expect(new Set(Object.keys(STRINGS.es))).toEqual(new Set(Object.keys(STRINGS.en)));
	});

	it('interpolates named placeholders and leaves templates untouched without params', () => {
		expect(tr('es', 'ping')).toBe(STRINGS.es.ping);
		expect(tr('en', 'rank_xp')).toBe(STRINGS.en.rank_xp);
		const withParams = tr('es', 'warn_ok_body', {user: '42', motivo: 'spam', total: 3});
		expect(withParams).toContain('42');
		expect(withParams).toContain('spam');
		expect(normalizeLang('en-US')).toBe('en');
		expect(normalizeLang('fr')).toBeNull();
	});
});

describe('utils', () => {
	it('parses durations, mentions and emoji tokens like the Python bot', () => {
		expect(parseTime('10m')).toBe(600);
		expect(parseTime('2h')).toBe(7200);
		expect(parseTime('1d')).toBe(86400);
		expect(parseTime('basura')).toBeNull();
		expect(formatDuration(600, 'es')).toContain('10');
		expect(extractMentionId('<@123>')).toBe('123');
		expect(extractMentionId('<@&456>')).toBe('456');
		expect(extractMentionId('789')).toBe('789');
		expect(extractMentionId('hola')).toBeNull();
		expect(parseEmojiToken('<:fuego:123>')).toEqual(['123', '<:fuego:123>', 'fuego:123']);
		expect(parseEmojiToken('🔥')).toEqual(['🔥', '🔥', '🔥']);
	});

	it('computes the XP curve 100·L²', () => {
		expect(xpForLevel(3)).toBe(900);
		expect(levelFromXp(0)).toBe(0);
		expect(levelFromXp(899)).toBe(2);
		expect(levelFromXp(900)).toBe(3);
	});

	it('matches badwords on word boundaries only', () => {
		expect(badwordHit('esto es malo hoy', ['malo'])).toBe('malo');
		expect(badwordHit('un malote cualquiera', ['malo'])).toBeNull();
	});
});

describe('Store', () => {
	it('round-trips config, warnings, kv, xp and custom commands', () => {
		const store = new Store(':memory:');
		expect(store.getConfig(GUILD).prefix).toBe('!');
		store.setConfig(GUILD, {prefix: '?', lang: 'en'});
		expect(store.getConfig(GUILD).prefix).toBe('?');
		expect(store.getConfig(GUILD).lang).toBe('en');
		store.addWarning(GUILD, USER, ADMIN, 'spam');
		store.addWarning(GUILD, USER, ADMIN, 'caps');
		expect(store.countWarnings(GUILD, USER)).toBe(2);
		expect(store.clearWarnings(GUILD, USER)).toBe(2);
		store.kvSet(GUILD, 'levels_enabled', '0');
		expect(store.kvGet(GUILD, 'levels_enabled')).toBe('0');
		store.xpAdd(GUILD, USER, 120, 1000);
		expect(store.xpGet(GUILD, USER)?.xp).toBe(120);
		expect(store.xpPosition(GUILD, USER)).toEqual([1, 1]);
		store.cmdSet(GUILD, 'hola', 'Hola');
		expect(store.cmdGet(GUILD, 'hola')).toBe('Hola');
		expect(store.cmdList(GUILD)).toEqual(['hola']);
		store.close();
	});
});

describe('command dispatch (shadow effects)', () => {
	it('answers ping with a plain send', async () => {
		const {bot, fx} = makeBot();
		await bot.handleMessage(msg({content: '!ping'}));
		const sends = fx.calls.filter((call) => call.kind === 'sendMessage');
		expect(sends.length).toBe(1);
		expect((sends[0].args[1] as {content?: string}).content).toBe(STRINGS.es.ping);
	});

	it('lets an admin warn and stores the warning; a normal user is refused', async () => {
		const {bot, fx, store} = makeBot();
		await bot.handleMessage(msg({authorId: USER, content: `!warn <@${ADMIN}> spam`}));
		expect(store.countWarnings(GUILD, ADMIN)).toBe(0);
		await bot.handleMessage(msg({authorId: ADMIN, content: `!warn <@${USER}> spam`}));
		expect(store.countWarnings(GUILD, USER)).toBe(1);
		const kinds = fx.calls.map((call) => call.kind);
		expect(kinds).toContain('sendMessage');
	});

	it('switches the guild language with config lang', async () => {
		const {bot, store} = makeBot();
		await bot.handleMessage(msg({authorId: ADMIN, content: '!config lang en'}));
		expect(store.getConfig(GUILD).lang).toBe('en');
		await bot.handleMessage(msg({authorId: ADMIN, content: '!ping'}));
		expect(store.getConfig(GUILD).lang).toBe('en');
	});

	it('runs custom commands without shadowing natives', async () => {
		const {bot, fx} = makeBot();
		await bot.handleMessage(msg({authorId: ADMIN, content: '!addcmd hola Hola {usuario}'}));
		await bot.handleMessage(msg({authorId: ADMIN, content: '!addcmd ping pisado'}));
		fx.calls.length = 0;
		await bot.handleMessage(msg({content: '!hola'}));
		const sends = fx.calls.filter((call) => call.kind === 'sendMessage');
		expect((sends[0].args[1] as {content?: string}).content).toBe('Hola usuario');
		await bot.handleMessage(msg({content: '!ping'}));
		const after = fx.calls.filter((call) => call.kind === 'sendMessage');
		expect((after[after.length - 1].args[1] as {content?: string}).content).toBe(STRINGS.es.ping);
	});

	it('grants passive XP once per cooldown window', async () => {
		const {bot, store} = makeBot();
		await bot.handleMessage(msg({id: 'm1', content: 'hola a todos'}));
		const first = store.xpGet(GUILD, USER)?.xp ?? 0;
		expect(first).toBeGreaterThanOrEqual(15);
		expect(first).toBeLessThanOrEqual(25);
		await bot.handleMessage(msg({id: 'm2', content: 'otro mensaje seguido'}));
		expect(store.xpGet(GUILD, USER)?.xp).toBe(first);
	});

	it('seeds poll reactions', async () => {
		const {bot, fx} = makeBot();
		await bot.handleMessage(msg({content: '!poll ¿Color favorito? | Rojo | Azul'}));
		const reactions = fx.calls.filter((call) => call.kind === 'addReaction');
		expect(reactions.length).toBe(2);
	});

	it('automod deletes a badword message and warns (after an admin enables it)', async () => {
		const {bot, fx, store} = makeBot();
		await bot.handleMessage(msg({authorId: ADMIN, content: '!automod on'}));
		await bot.handleMessage(msg({authorId: ADMIN, content: '!automod badwords add malo'}));
		fx.calls.length = 0;
		await bot.handleMessage(msg({id: 'm9', content: 'esto es malo hoy'}));
		expect(fx.calls.some((call) => call.kind === 'deleteMessage')).toBe(true);
		expect(store.countWarnings(GUILD, USER)).toBe(1);
	});
});
