// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TeamID, UserID} from '@app/api/BrandedTypes';

export interface DeveloperTeamRow {
	team_id: TeamID;
	name: string;
	owner_user_id: UserID;
	created_at: Date;
	updated_at: Date;
}

export const DEVELOPER_TEAM_COLUMNS = [
	'team_id',
	'name',
	'owner_user_id',
	'created_at',
	'updated_at',
] as const satisfies ReadonlyArray<keyof DeveloperTeamRow>;

export interface DeveloperTeamMemberRow {
	team_id: TeamID;
	user_id: UserID;
	role: string;
	created_at: Date;
}

export const DEVELOPER_TEAM_MEMBER_COLUMNS = [
	'team_id',
	'user_id',
	'role',
	'created_at',
] as const satisfies ReadonlyArray<keyof DeveloperTeamMemberRow>;

export interface DeveloperTeamMemberByUserRow {
	user_id: UserID;
	team_id: TeamID;
}

export const DEVELOPER_TEAM_MEMBER_BY_USER_COLUMNS = [
	'user_id',
	'team_id',
] as const satisfies ReadonlyArray<keyof DeveloperTeamMemberByUserRow>;
