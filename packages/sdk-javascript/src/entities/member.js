// SPDX-License-Identifier: Apache-2.0

import {BaseEntity} from './base.js';
import {User} from './user.js';

/** A user's membership in one guild. */
export class GuildMember extends BaseEntity {
	guildId;

	constructor(client, raw, guildId) {
		super(client, raw);
		this.guildId = guildId;
	}

	get userId() {
		return this.raw.user?.id ?? this.raw.user_id ?? '';
	}

	get user() {
		return this.raw.user ? new User(this.client, this.raw.user) : null;
	}

	get nick() {
		return this.raw.nick ?? null;
	}

	get displayName() {
		return this.nick ?? this.raw.user?.username ?? this.userId;
	}

	/** Role ids this member holds (without @everyone, which is implicit). */
	get roleIds() {
		return this.raw.roles ?? [];
	}

	get joinedAt() {
		return this.raw.joined_at ? new Date(this.raw.joined_at) : null;
	}

	/** When the current timeout ends, or null when not timed out. */
	get timeoutUntil() {
		return this.raw.communication_disabled_until ? new Date(this.raw.communication_disabled_until) : null;
	}

	get mention() {
		return `<@${this.userId}>`;
	}

	toString() {
		return this.mention;
	}

	async kick(reason) {
		await this.client.rest.guilds.kick(this.guildId, this.userId, reason);
	}

	async ban(options = {}, reason) {
		await this.client.rest.guilds.ban(this.guildId, this.userId, options, reason);
	}

	async unban(reason) {
		await this.client.rest.guilds.unban(this.guildId, this.userId, reason);
	}

	/** Time this member out until `until`; pass null to lift the timeout. */
	async timeout(until, reason) {
		const updated = await this.client.rest.guilds.updateMember(
			this.guildId,
			this.userId,
			{communication_disabled_until: until ? until.toISOString() : null},
			reason,
		);
		return new GuildMember(this.client, updated, this.guildId);
	}

	async setNick(nick, reason) {
		const updated = await this.client.rest.guilds.updateMember(this.guildId, this.userId, {nick}, reason);
		return new GuildMember(this.client, updated, this.guildId);
	}

	async addRole(roleId, reason) {
		await this.client.rest.guilds.addMemberRole(this.guildId, this.userId, roleId, reason);
	}

	async removeRole(roleId, reason) {
		await this.client.rest.guilds.removeMemberRole(this.guildId, this.userId, roleId, reason);
	}

	/** This member's base permissions in the guild (roles resolved, owner and admin short-circuits applied). */
	async permissions() {
		return this.client.computeGuildPermissions(this);
	}

	async hasPermission(flag) {
		const permissions = await this.permissions();
		return permissions.has(flag);
	}
}
