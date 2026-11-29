// SPDX-License-Identifier: Apache-2.0

import type {Channel} from './entities/channel';
import type {Guild} from './entities/guild';
import type {GuildMember} from './entities/member';
import type {Role} from './entities/role';
import type {User} from './entities/user';
import type {Snowflake} from './types/index';

/**
 * The client's entity cache, fed by READY and the gateway's create /
 * update / delete dispatches. It is what makes permission math and
 * `guild.channels`-style accessors possible without extra requests.
 * Disable it with `cache: false` in the client options; the maps then
 * simply stay empty and entities still work through REST.
 */
export class ClientCache {
	readonly guilds = new Map<Snowflake, Guild>();
	readonly channels = new Map<Snowflake, Channel>();
	readonly users = new Map<Snowflake, User>();
	/** Roles by guild id, then by role id. */
	readonly roles = new Map<Snowflake, Map<Snowflake, Role>>();
	/** Members by `guildId:userId`. */
	readonly members = new Map<string, GuildMember>();

	static memberKey(guildId: Snowflake, userId: Snowflake): string {
		return `${guildId}:${userId}`;
	}

	setMember(member: GuildMember): void {
		this.members.set(ClientCache.memberKey(member.guildId, member.userId), member);
	}

	getMember(guildId: Snowflake, userId: Snowflake): GuildMember | undefined {
		return this.members.get(ClientCache.memberKey(guildId, userId));
	}

	removeMember(guildId: Snowflake, userId: Snowflake): void {
		this.members.delete(ClientCache.memberKey(guildId, userId));
	}

	setRoles(guildId: Snowflake, roles: Role[]): void {
		this.roles.set(guildId, new Map(roles.map((role) => [role.id, role])));
	}
}
