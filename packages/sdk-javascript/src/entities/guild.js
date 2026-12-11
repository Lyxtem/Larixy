// SPDX-License-Identifier: Apache-2.0

import {GuildFeatures} from '../types/index.js';
import {BaseEntity} from './base.js';
import {Channel} from './channel.js';
import {GuildMember} from './member.js';
import {Role} from './role.js';

/** A guild (server). */
export class Guild extends BaseEntity {
	/** True when this is an unavailable stub (outage or not yet synced). */
	unavailable = false;

	get id() {
		return this.raw.id;
	}

	get name() {
		return this.raw.name;
	}

	get ownerId() {
		return this.raw.owner_id ?? undefined;
	}

	get memberCount() {
		return this.raw.member_count ?? undefined;
	}

	get icon() {
		return this.raw.icon ?? null;
	}

	/**
	 * The guild's feature strings (see `GuildFeatures`), in no fixed
	 * order. A copy: mutating it does not touch `raw`.
	 */
	get features() {
		return [...(this.raw.features ?? [])];
	}

	hasFeature(feature) {
		return this.features.includes(feature);
	}

	/** True when the guild has verified status (Verify program). */
	get verified() {
		return this.hasFeature(GuildFeatures.Verified);
	}

	/** True when the guild has partnered status (Partner program). */
	get partnered() {
		return this.hasFeature(GuildFeatures.Partnered);
	}

	/** True when the guild is listed in discovery. */
	get discoverable() {
		return this.hasFeature(GuildFeatures.Discoverable);
	}

	/** The guild's custom invite code, when it has one. */
	get vanityUrlCode() {
		return this.raw.vanity_url_code ?? null;
	}

	/** Custom guild badge ids, in no fixed order. */
	get badgeIds() {
		return [...(this.raw.badge_ids ?? [])];
	}

	/** Channels of this guild currently in the client cache. */
	get channels() {
		return [...this.client.cache.channels.values()].filter((channel) => channel.guildId === this.id);
	}

	/** Roles of this guild currently in the client cache. */
	get roles() {
		return [...(this.client.cache.roles.get(this.id)?.values() ?? [])];
	}

	/** Members of this guild currently in the client cache. */
	get members() {
		return [...this.client.cache.members.values()].filter((member) => member.guildId === this.id);
	}

	/** The @everyone role (its id is the guild id). */
	get everyoneRole() {
		return this.client.cache.roles.get(this.id)?.get(this.id);
	}

	async fetchChannels() {
		const channels = await this.client.rest.guilds.listChannels(this.id);
		return channels.map((raw) => {
			const channel = new Channel(this.client, raw);
			this.client.cache.channels.set(channel.id, channel);
			return channel;
		});
	}

	async fetchRoles() {
		const roles = await this.client.rest.guilds.listRoles(this.id);
		const map = new Map();
		for (const raw of roles) {
			const role = new Role(this.client, raw, this.id);
			map.set(role.id, role);
		}
		this.client.cache.roles.set(this.id, map);
		return [...map.values()];
	}

	async fetchMember(userId) {
		const raw = await this.client.rest.guilds.getMember(this.id, userId);
		const member = new GuildMember(this.client, raw, this.id);
		this.client.cache.setMember(member);
		return member;
	}

	/** Leave this guild. */
	async leave() {
		await this.client.rest.guilds.leave(this.id);
		this.client.cache.guilds.delete(this.id);
	}

	toString() {
		return this.name;
	}
}
