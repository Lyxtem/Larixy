// SPDX-License-Identifier: Apache-2.0

/**
 * The client's entity cache, fed by READY and the gateway's create /
 * update / delete dispatches. It is what makes permission math and
 * `guild.channels`-style accessors possible without extra requests.
 * Disable it with `cache: false` in the client options; the maps then
 * simply stay empty and entities still work through REST.
 */
export class ClientCache {
	guilds = new Map();
	channels = new Map();
	users = new Map();
	/** Roles by guild id, then by role id. */
	roles = new Map();
	/** Members by `guildId:userId`. */
	members = new Map();

	static memberKey(guildId, userId) {
		return `${guildId}:${userId}`;
	}

	setMember(member) {
		this.members.set(ClientCache.memberKey(member.guildId, member.userId), member);
	}

	getMember(guildId, userId) {
		return this.members.get(ClientCache.memberKey(guildId, userId));
	}

	removeMember(guildId, userId) {
		this.members.delete(ClientCache.memberKey(guildId, userId));
	}

	setRoles(guildId, roles) {
		this.roles.set(guildId, new Map(roles.map((role) => [role.id, role])));
	}
}
