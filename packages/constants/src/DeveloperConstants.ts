// SPDX-License-Identifier: AGPL-3.0-or-later

export const TeamRoles = {
	OWNER: 'owner',
	ADMIN: 'admin',
	DEVELOPER: 'developer',
	READ_ONLY: 'read_only',
} as const;

export type TeamRole = (typeof TeamRoles)[keyof typeof TeamRoles];

export const TeamRoleLevels: Record<TeamRole, number> = {
	[TeamRoles.OWNER]: 4,
	[TeamRoles.ADMIN]: 3,
	[TeamRoles.DEVELOPER]: 2,
	[TeamRoles.READ_ONLY]: 1,
};

export const MAX_TEAM_MEMBERS = 100;
export const MAX_TEAMS_PER_USER = 10;

export const DirectoryListingStatuses = {
	DRAFT: 'draft',
	PENDING: 'pending',
	APPROVED: 'approved',
	REJECTED: 'rejected',
	UNLISTED: 'unlisted',
} as const;

