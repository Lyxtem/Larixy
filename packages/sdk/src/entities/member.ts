// SPDX-License-Identifier: Apache-2.0

import type {PermissionsBitField, PermissionFlag, PermissionResolvable} from '../builders/permissions';
import type {GuildMemberResponse} from '../types/api.generated';
import type {BanGuildMemberRequest} from '../types/operations.generated';
import type {Snowflake} from '../types/index';
import {BaseEntity} from './base';
import {User} from './user';

/** A user's membership in one guild. */
export class GuildMember extends BaseEntity<GuildMemberResponse> {
	readonly guildId: Snowflake;

	constructor(client: GuildMember['client'], raw: GuildMemberResponse, guildId: Snowflake) {
		super(client, raw);
		this.guildId = guildId;
	}

	get userId(): Snowflake {
		return this.raw.user?.id ?? (this.raw as {user_id?: Snowflake}).user_id ?? ('' as Snowflake);
	}

	get user(): User | null {
		return this.raw.user ? new User(this.client, this.raw.user) : null;
	}

	get nick(): string | null {
		return this.raw.nick ?? null;
	}

	get displayName(): string {
		return this.nick ?? this.raw.user?.username ?? this.userId;
	}

	/** Role ids this member holds (without @everyone, which is implicit). */
	get roleIds(): Snowflake[] {
		return (this.raw.roles ?? []) as Snowflake[];
	}

	get joinedAt(): Date | null {
		return this.raw.joined_at ? new Date(this.raw.joined_at) : null;
	}

	/** When the current timeout ends, or null when not timed out. */
	get timeoutUntil(): Date | null {
		return this.raw.communication_disabled_until ? new Date(this.raw.communication_disabled_until) : null;
	}

	get mention(): string {
		return `<@${this.userId}>`;
	}

	override toString(): string {
		return this.mention;
	}

	async kick(reason?: string): Promise<void> {
		await this.client.rest.guilds.kick(this.guildId, this.userId, reason);
	}

	async ban(options: BanGuildMemberRequest = {}, reason?: string): Promise<void> {
		await this.client.rest.guilds.ban(this.guildId, this.userId, options, reason);
	}

	async unban(reason?: string): Promise<void> {
		await this.client.rest.guilds.unban(this.guildId, this.userId, reason);
	}

	/** Time this member out until `until`; pass null to lift the timeout. */
	async timeout(until: Date | null, reason?: string): Promise<GuildMember> {
		const updated = await this.client.rest.guilds.updateMember(
			this.guildId,
			this.userId,
			{communication_disabled_until: until ? until.toISOString() : null},
			reason,
		);
		return new GuildMember(this.client, updated, this.guildId);
	}

	async setNick(nick: string | null, reason?: string): Promise<GuildMember> {
		const updated = await this.client.rest.guilds.updateMember(this.guildId, this.userId, {nick}, reason);
		return new GuildMember(this.client, updated, this.guildId);
	}

	async addRole(roleId: Snowflake, reason?: string): Promise<void> {
		await this.client.rest.guilds.addMemberRole(this.guildId, this.userId, roleId, reason);
	}

	async removeRole(roleId: Snowflake, reason?: string): Promise<void> {
		await this.client.rest.guilds.removeMemberRole(this.guildId, this.userId, roleId, reason);
	}

	/** This member's base permissions in the guild (roles resolved, owner and admin short-circuits applied). */
	async permissions(): Promise<PermissionsBitField> {
		return this.client.computeGuildPermissions(this);
	}

	async hasPermission(flag: PermissionResolvable | PermissionFlag): Promise<boolean> {
		const permissions = await this.permissions();
		return permissions.has(flag as PermissionResolvable);
	}
}
