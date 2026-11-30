// SPDX-License-Identifier: AGPL-3.0-or-later

import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import {
	formatBotPermissionsQuery,
	getPermissionFlagByKey,
	type BotPermissionOption,
} from '@app/features/permissions/utils/PermissionUtils';
import * as AvatarUtils from '@app/features/user/utils/AvatarUtils';
import {TeamRoleLevels, TeamRoles, type TeamRole} from '@larixy/constants/src/DeveloperConstants';

/**
 * The application icon is served from the same `icons` media path as guild
 * icons, keyed by the application id.
 */
export function getApplicationIconUrl(application: Pick<DeveloperApplication, 'id' | 'icon'>): string {
	if (!application.icon) {
		return '';
	}
	return AvatarUtils.getGuildIconURL({id: application.id, icon: application.icon});
}

export function getBotAvatarUrl(application: DeveloperApplication): string | null {
	if (!application.bot) {
		return null;
	}
	return AvatarUtils.getUserAvatarURL({id: application.bot.id, avatar: application.bot.avatar}, false);
}

export function isTeamRole(role: string | null | undefined): role is TeamRole {
	return role === TeamRoles.OWNER || role === TeamRoles.ADMIN || role === TeamRoles.DEVELOPER || role === TeamRoles.READ_ONLY;
}

export function teamRoleLevel(role: string | null | undefined): number {
	return isTeamRole(role) ? TeamRoleLevels[role] : 0;
}

/** Whether a member with `role` can edit application settings (developer level or above). */
export function canEditApplication(role: string | null | undefined): boolean {
	return teamRoleLevel(role) >= TeamRoleLevels[TeamRoles.DEVELOPER];
}

/** Whether a member with `role` can manage the team and transfer applications (admin level or above). */
export function canAdminister(role: string | null | undefined): boolean {
	return teamRoleLevel(role) >= TeamRoleLevels[TeamRoles.ADMIN];
}

export function isTeamOwner(role: string | null | undefined): boolean {
	return role === TeamRoles.OWNER;
}

/** Converts a stored permissions decimal string into the set of selected permission keys. */
export function permissionKeysFromDecimal(
	decimal: string | null,
	options: Array<BotPermissionOption>,
): Record<string, boolean> {
	const result: Record<string, boolean> = {};
	if (!decimal) {
		return result;
	}
	let total: bigint;
	try {
		total = BigInt(decimal);
	} catch {
		return result;
	}
	for (const option of options) {
		const flag = getPermissionFlagByKey(option.id);
		if (flag !== undefined && flag !== 0n && (total & flag) === flag) {
			result[option.id] = true;
		}
	}
	return result;
}

/** Converts the selected permission keys back into the stored decimal string (null when empty). */
export function permissionDecimalFromKeys(selected: Record<string, boolean>): string | null {
	const keys = Object.entries(selected)
		.filter(([, enabled]) => enabled)
		.map(([key]) => key);
	if (keys.length === 0) {
		return null;
	}
	return formatBotPermissionsQuery(keys);
}

export function formatCount(value: number): string {
	return value.toLocaleString('en-US');
}

export function formatDate(iso: string | null | undefined): string {
	if (!iso) {
		return '';
	}
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) {
		return '';
	}
	return date.toLocaleDateString('en-US', {year: 'numeric', month: 'short', day: 'numeric'});
}
