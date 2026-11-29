// SPDX-License-Identifier: Apache-2.0

import type {GuildResponse} from '../types/api.generated';
import type {Snowflake} from '../types/index';
import {BaseEntity} from './base';
import {Channel} from './channel';
import {GuildMember} from './member';
import {Role} from './role';

/** A guild (server). */
export class Guild extends BaseEntity<GuildResponse> {
	/** True when this is an unavailable stub (outage or not yet synced). */
	unavailable = false;

	get id(): Snowflake {
		return this.raw.id;
	}

	get name(): string {
		return this.raw.name;
	}

	get ownerId(): Snowflake | undefined {
		return this.raw.owner_id ?? undefined;
	}

	get memberCount(): number | undefined {
		return this.raw.member_count ?? undefined;
	}

	get icon(): string | null {
		return this.raw.icon ?? null;
	}

	/** Channels of this guild currently in the client cache. */
	get channels(): Channel[] {
		return [...this.client.cache.channels.values()].filter((channel) => channel.guildId === this.id);
	}

	/** Roles of this guild currently in the client cache. */
	get roles(): Role[] {
		return [...(this.client.cache.roles.get(this.id)?.values() ?? [])];
	}

	/** Members of this guild currently in the client cache. */
	get members(): GuildMember[] {
		return [...this.client.cache.members.values()].filter((member) => member.guildId === this.id);
	}

	/** The @everyone role (its id is the guild id). */
	get everyoneRole(): Role | undefined {
		return this.client.cache.roles.get(this.id)?.get(this.id);
	}

	async fetchChannels(): Promise<Channel[]> {
		const channels = await this.client.rest.guilds.listChannels(this.id);
		return (channels as Array<Channel['raw']>).map((raw) => {
			const channel = new Channel(this.client, raw);
			this.client.cache.channels.set(channel.id, channel);
			return channel;
		});
	}

	async fetchRoles(): Promise<Role[]> {
		const roles = await this.client.rest.guilds.listRoles(this.id);
		const map = new Map<Snowflake, Role>();
		for (const raw of roles as Array<Role['raw']>) {
			const role = new Role(this.client, raw, this.id);
			map.set(role.id, role);
		}
		this.client.cache.roles.set(this.id, map);
		return [...map.values()];
	}

	async fetchMember(userId: Snowflake): Promise<GuildMember> {
		const raw = await this.client.rest.guilds.getMember(this.id, userId);
		const member = new GuildMember(this.client, raw, this.id);
		this.client.cache.setMember(member);
		return member;
	}

	/** Leave this guild. */
	async leave(): Promise<void> {
		await this.client.rest.guilds.leave(this.id);
		this.client.cache.guilds.delete(this.id);
	}

	override toString(): string {
		return this.name;
	}
}
