// SPDX-License-Identifier: Apache-2.0

import {ALL_PERMISSIONS, PermissionFlags, PermissionsBitField} from './builders/permissions.js';
import {ClientCache} from './cache.js';
import {Channel} from './entities/channel.js';
import {Guild} from './entities/guild.js';
import {Interaction, ModalSubmitInteraction} from './entities/interaction.js';
import {GuildMember} from './entities/member.js';
import {Message} from './entities/message.js';
import {Role} from './entities/role.js';
import {User} from './entities/user.js';
import {GatewayClient} from './gateway/client.js';
import {Emitter} from './gateway/emitter.js';
import {RESTClient} from './rest/client.js';
import {GATEWAY_EVENTS, InteractionTypes} from './types/index.js';

/**
 * The high-level bot client: a REST client and a gateway client wired
 * together, an entity cache fed by gateway events, entity-wrapped
 * event handlers, and permission computation over the cache.
 *
 *   const client = new Client({token});
 *   client.on('messageCreate', (message) => message.reply('hi'));
 *   await client.login();
 *
 * Events: ready, resumed, messageCreate, messageUpdate, messageDelete,
 * messageReactionAdd, guildCreate, guildUpdate, guildDelete,
 * guildMemberAdd, guildMemberUpdate, guildMemberRemove, channelCreate,
 * channelUpdate, channelDelete, interactionCreate (Interaction),
 * modalSubmit (ModalSubmitInteraction), presenceError (non-fatal Rich
 * Presence error), raw ({t, d}), disconnected,
 * reconnecting, error.
 *
 * @typedef {object} ClientOptions
 * @property {string} token Bot token, without the `Bot ` prefix.
 * @property {string} [origin] Instance origin (REST discovery + gateway fallback). Default https://larixy.xyz.
 * @property {string} [baseUrl] Full REST base URL; skips discovery when given.
 * @property {string} [gatewayUrl] Explicit gateway URL; skips /gateway/bot when given.
 * @property {Function} [fetch] Custom fetch for REST (tests, proxies). Defaults to global fetch.
 * @property {Function} [webSocket] WebSocket implementation factory (see the gateway module).
 * @property {object} [presence] Presence sent with Identify.
 * @property {number} [flags] Identify session flags.
 * @property {string[]} [ignoredEvents] Gateway events the session is not interested in.
 * @property {boolean} [cache] Keep the entity cache fed by gateway events. Default true.
 * @property {object} [reconnect] Gateway reconnect options.
 */
export class Client extends Emitter {
	rest;
	gateway;
	cache = new ClientCache();
	/** The bot's own user, set once READY arrives. */
	user = null;
	#cacheEnabled;

	/** @param {ClientOptions} options */
	constructor(options) {
		super();
		this.#cacheEnabled = options.cache !== false;
		this.rest = new RESTClient({token: options.token, origin: options.origin, baseUrl: options.baseUrl, fetch: options.fetch});
		this.gateway = new GatewayClient({
			token: options.token,
			url: options.gatewayUrl,
			resolveUrl: async () => {
				try {
					return (await this.rest.getGatewayBot()).url;
				} catch {
					return this.rest.transport.gatewayUrl();
				}
			},
			webSocket: options.webSocket,
			presence: options.presence,
			flags: options.flags,
			ignoredEvents: options.ignoredEvents,
			reconnect: options.reconnect,
		});
		this.#wireGateway();
	}

	/** Connect the gateway and wait for the first READY. */
	async login() {
		await this.gateway.connect();
		return this;
	}

	/** Disconnect the gateway. REST keeps working. */
	destroy() {
		this.gateway.disconnect();
	}

	/** Guilds currently in the cache. */
	get guilds() {
		return [...this.cache.guilds.values()];
	}

	/**
	 * Publish this session's presence, including its Rich Presence
	 * activity (`activities`, at most one in V1, bots only). Omitting
	 * `activities` leaves it unchanged; `activities: []` clears it.
	 * Non-fatal rejections arrive as `presenceError`.
	 */
	setPresence(presence) {
		this.gateway.updatePresence(presence);
	}

	// --- permissions ---

	/**
	 * A member's base permissions in their guild: @everyone plus their
	 * roles, with the owner and ADMINISTRATOR short-circuits. Roles
	 * come from the cache, or from REST when the guild is not cached.
	 */
	async computeGuildPermissions(member) {
		const guild = this.cache.guilds.get(member.guildId);
		if (guild?.ownerId !== undefined && guild.ownerId === member.userId) {
			return new PermissionsBitField(ALL_PERMISSIONS);
		}
		let roleMap = this.cache.roles.get(member.guildId);
		if (!roleMap) {
			const raws = await this.rest.guilds.listRoles(member.guildId);
			const roles = raws.map((raw) => new Role(this, raw, member.guildId));
			this.cache.setRoles(member.guildId, roles);
			roleMap = this.cache.roles.get(member.guildId);
		}
		let bits = roleMap?.get(member.guildId)?.permissions.bitfield ?? 0n;
		for (const roleId of member.roleIds) {
			bits |= roleMap?.get(roleId)?.permissions.bitfield ?? 0n;
		}
		if ((bits & PermissionFlags.ADMINISTRATOR) !== 0n) {
			return new PermissionsBitField(ALL_PERMISSIONS);
		}
		return new PermissionsBitField(bits);
	}

	/**
	 * A member's effective permissions in one channel: the guild base
	 * with the channel's permission overwrites applied in order
	 * (@everyone, then the member's roles together, then the member).
	 */
	async computeChannelPermissions(member, channel) {
		const base = await this.computeGuildPermissions(member);
		if (base.bitfield === ALL_PERMISSIONS) {
			return base;
		}
		let bits = base.bitfield;
		const overwrites = channel.raw.permission_overwrites ?? [];
		const everyone = overwrites.find((overwrite) => overwrite.type === 0 && overwrite.id === member.guildId);
		if (everyone) {
			bits = (bits & ~BigInt(everyone.deny)) | BigInt(everyone.allow);
		}
		let roleAllow = 0n;
		let roleDeny = 0n;
		for (const overwrite of overwrites) {
			if (overwrite.type === 0 && member.roleIds.includes(overwrite.id)) {
				roleAllow |= BigInt(overwrite.allow);
				roleDeny |= BigInt(overwrite.deny);
			}
		}
		bits = (bits & ~roleDeny) | roleAllow;
		const own = overwrites.find((overwrite) => overwrite.type === 1 && overwrite.id === member.userId);
		if (own) {
			bits = (bits & ~BigInt(own.deny)) | BigInt(own.allow);
		}
		return new PermissionsBitField(bits);
	}

	// --- gateway wiring ---

	#wireGateway() {
		const gateway = this.gateway;
		for (const t of GATEWAY_EVENTS) {
			gateway.on(t, (d) => this.emit('raw', {t, d}));
		}
		gateway.on('disconnected', (info) => this.emit('disconnected', info));
		gateway.on('reconnecting', (info) => this.emit('reconnecting', info));
		gateway.on('error', (error) => this.emit('error', error));

		gateway.on('READY', (ready) => {
			const user = new User(this, ready.user);
			this.user = user;
			if (this.#cacheEnabled) {
				this.cache.users.set(user.id, user);
				for (const stub of ready.guilds) {
					if (!this.cache.guilds.has(stub.id)) {
						const guild = new Guild(this, {id: stub.id, name: ''});
						guild.unavailable = true;
						this.cache.guilds.set(guild.id, guild);
					}
				}
			}
			this.emit('ready', this);
		});
		gateway.on('RESUMED', () => this.emit('resumed', this));
		gateway.on('PRESENCE_ERROR', (payload) => this.emit('presenceError', payload));

		gateway.on('GUILD_CREATE', (payload) => {
			const guild = this.#upsertGuild(payload);
			if (guild) {
				this.emit('guildCreate', guild);
			}
		});
		gateway.on('GUILD_UPDATE', (payload) => {
			const guild = new Guild(this, payload);
			if (this.#cacheEnabled) {
				this.cache.guilds.set(guild.id, guild);
			}
			this.emit('guildUpdate', guild);
		});
		gateway.on('GUILD_DELETE', (payload) => {
			const unavailable = payload.unavailable === true;
			const cached = this.cache.guilds.get(payload.id);
			if (this.#cacheEnabled) {
				if (unavailable && cached) {
					cached.unavailable = true;
				} else {
					this.cache.guilds.delete(payload.id);
				}
			}
			this.emit('guildDelete', {id: payload.id, unavailable, raw: payload});
		});

		gateway.on('CHANNEL_CREATE', (payload) => this.emit('channelCreate', this.#upsertChannel(payload)));
		gateway.on('CHANNEL_UPDATE', (payload) => this.emit('channelUpdate', this.#upsertChannel(payload)));
		gateway.on('CHANNEL_DELETE', (payload) => {
			const channel = new Channel(this, payload);
			if (this.#cacheEnabled) {
				this.cache.channels.delete(channel.id);
			}
			this.emit('channelDelete', channel);
		});

		gateway.on('GUILD_MEMBER_ADD', (payload) => {
			const member = new GuildMember(this, payload, payload.guild_id);
			if (this.#cacheEnabled) {
				this.cache.setMember(member);
				if (payload.user) {
					this.cache.users.set(payload.user.id, new User(this, payload.user));
				}
			}
			this.emit('guildMemberAdd', member);
		});
		gateway.on('GUILD_MEMBER_UPDATE', (payload) => {
			const member = new GuildMember(this, payload, payload.guild_id);
			if (this.#cacheEnabled) {
				this.cache.setMember(member);
			}
			this.emit('guildMemberUpdate', member);
		});
		gateway.on('GUILD_MEMBER_REMOVE', (payload) => {
			if (this.#cacheEnabled) {
				this.cache.removeMember(payload.guild_id, payload.user.id);
			}
			// The remove payload carries only the user's id.
			const user = new User(this, payload.user);
			this.emit('guildMemberRemove', {guildId: payload.guild_id, user, raw: payload});
		});

		gateway.on('MESSAGE_CREATE', (payload) => {
			const message = new Message(this, payload);
			if (this.#cacheEnabled && payload.author) {
				this.cache.users.set(payload.author.id, new User(this, payload.author));
			}
			this.emit('messageCreate', message);
		});
		gateway.on('MESSAGE_UPDATE', (payload) => {
			this.emit('messageUpdate', new Message(this, payload));
		});
		gateway.on('MESSAGE_DELETE', (payload) => {
			this.emit('messageDelete', {id: payload.id, channelId: payload.channel_id, guildId: payload.guild_id, raw: payload});
		});
		gateway.on('MESSAGE_REACTION_ADD', (payload) => {
			this.emit('messageReactionAdd', payload);
		});

		gateway.on('INTERACTION_CREATE', (payload) => {
			const interaction = payload?.type === InteractionTypes.ModalSubmit
				? new ModalSubmitInteraction(this, payload)
				: new Interaction(this, payload);
			if (this.#cacheEnabled) {
				const user = interaction.user;
				if (user) {
					this.cache.users.set(user.id, user);
				}
				const member = interaction.member;
				if (member) {
					this.cache.setMember(member);
				}
			}
			this.emit('interactionCreate', interaction);
			if (interaction.isModalSubmit()) {
				this.emit('modalSubmit', interaction);
			}
		});
	}

	#upsertGuild(payload) {
		if (!('properties' in payload)) {
			// An unavailable stub: keep any fuller cached copy.
			return this.cache.guilds.get(payload.id) ?? null;
		}
		const guild = new Guild(this, payload.properties);
		guild.unavailable = payload.unavailable === true;
		if (this.#cacheEnabled) {
			this.cache.guilds.set(guild.id, guild);
			this.cache.setRoles(guild.id, payload.roles.map((raw) => new Role(this, raw, guild.id)));
			for (const raw of payload.channels) {
				const channel = new Channel(this, raw);
				this.cache.channels.set(channel.id, channel);
			}
			for (const raw of payload.members) {
				this.cache.setMember(new GuildMember(this, raw, guild.id));
			}
		}
		return guild;
	}

	#upsertChannel(raw) {
		const channel = new Channel(this, raw);
		if (this.#cacheEnabled) {
			this.cache.channels.set(channel.id, channel);
		}
		return channel;
	}
}
