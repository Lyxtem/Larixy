// SPDX-License-Identifier: AGPL-3.0-or-later

import {ALL_PERMISSIONS, PermissionFlags, type Client} from '@larixy/sdk';

/**
 * Permission resolution, mirroring the Python bot's strategy:
 * 1. The guild owner can do everything.
 * 2. If the member object carries a computed `permissions` bitfield,
 *    use it.
 * 3. Otherwise sum the bitfields of the member's roles (including
 *    @everyone) from the guild's role list.
 * 4. The ADMINISTRATOR bit grants any permission.
 */

export const COMMAND_PERMISSIONS: Record<string, bigint> = {
	config: PermissionFlags.ADMINISTRATOR | PermissionFlags.MANAGE_GUILD,
	warn: PermissionFlags.MODERATE_MEMBERS | PermissionFlags.KICK_MEMBERS | PermissionFlags.BAN_MEMBERS,
	timeout: PermissionFlags.MODERATE_MEMBERS,
	kick: PermissionFlags.KICK_MEMBERS,
	ban: PermissionFlags.BAN_MEMBERS,
	purge: PermissionFlags.MANAGE_MESSAGES,
};

/** The member's permission bitfield, or null when it cannot be known. */
export async function memberPermissions(client: Client, guildId: string, userId: string): Promise<bigint | null> {
	try {
		const guild = await client.rest.guilds.get(guildId as never);
		if (guild && String(guild.owner_id) === String(userId)) {
			return ALL_PERMISSIONS;
		}
	} catch {
		// Fall through to the member lookup.
	}
	let member: unknown;
	try {
		member = await client.rest.guilds.getMember(guildId as never, userId as never);
	} catch {
		return null;
	}
	if (!member || typeof member !== 'object') {
		return null;
	}
	const record = member as {permissions?: string | number; roles?: string[]};
	if (record.permissions !== undefined && record.permissions !== null) {
		try {
			return BigInt(record.permissions);
		} catch {
			// Fall through to the role sum.
		}
	}
	const roleIds = new Set<string>((record.roles ?? []).map(String));
	roleIds.add(String(guildId)); // @everyone has the guild's id
	let total = 0n;
	try {
		const roles = await client.rest.guilds.listRoles(guildId as never);
		for (const role of roles as Array<{id: string; permissions: string}>) {
			if (roleIds.has(String(role.id))) {
				try {
					total |= BigInt(role.permissions);
				} catch {
					continue;
				}
			}
		}
	} catch {
		return null;
	}
	return total;
}

/** True when `perms` holds any of the mask's bits (admin holds all). */
export function hasPermission(perms: bigint | null, mask: bigint): boolean {
	if (perms === null) {
		return false;
	}
	if ((perms & PermissionFlags.ADMINISTRATOR) !== 0n) {
		return true;
	}
	return (perms & mask) !== 0n;
}
