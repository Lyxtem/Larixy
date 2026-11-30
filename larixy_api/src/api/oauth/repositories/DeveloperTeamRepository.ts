// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TeamID, UserID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchMany, fetchOne} from '@app/api/database/CassandraQueryExecution';
import type {
	DeveloperTeamMemberByUserRow,
	DeveloperTeamMemberRow,
	DeveloperTeamRow,
} from '@app/api/database/types/DeveloperTeamTypes';
import {DeveloperTeamMembers, DeveloperTeamMembersByUser, DeveloperTeams} from '@app/api/Tables';
import {TeamRoles, type TeamRole} from '@larixy/constants/src/DeveloperConstants';

const FETCH_TEAM_BY_ID = DeveloperTeams.selectCql({
	where: DeveloperTeams.where.eq('team_id'),
	limit: 1,
});
const FETCH_TEAM_IDS_BY_USER = DeveloperTeamMembersByUser.selectCql({
	where: DeveloperTeamMembersByUser.where.eq('user_id'),
});
const FETCH_MEMBERS_BY_TEAM = DeveloperTeamMembers.selectCql({
	where: DeveloperTeamMembers.where.eq('team_id'),
});

export class DeveloperTeamRepository {
	async getTeam(teamId: TeamID): Promise<DeveloperTeamRow | null> {
		return fetchOne<DeveloperTeamRow>(FETCH_TEAM_BY_ID, {team_id: teamId});
	}

	async listTeamIdsByUser(userId: UserID): Promise<Array<TeamID>> {
		const rows = await fetchMany<DeveloperTeamMemberByUserRow>(FETCH_TEAM_IDS_BY_USER, {user_id: userId});
		return rows.map((row) => row.team_id);
	}

	async listMembers(teamId: TeamID): Promise<Array<DeveloperTeamMemberRow>> {
		return fetchMany<DeveloperTeamMemberRow>(FETCH_MEMBERS_BY_TEAM, {team_id: teamId});
	}

	async getMember(teamId: TeamID, userId: UserID): Promise<DeveloperTeamMemberRow | null> {
		const rows = await fetchMany<DeveloperTeamMemberRow>(FETCH_MEMBERS_BY_TEAM, {team_id: teamId});
		return rows.find((row) => row.user_id === userId) ?? null;
	}

	/**
	 * The effective role of a user in a team. The team owner always has the
	 * owner role, even if their membership row is missing.
	 */
	async getMemberRole(teamId: TeamID, userId: UserID): Promise<TeamRole | null> {
		const member = await this.getMember(teamId, userId);
		if (member) {
			return member.role as TeamRole;
		}
		const team = await this.getTeam(teamId);
		if (team && team.owner_user_id === userId) {
			return TeamRoles.OWNER;
		}
		return null;
	}

	async upsertTeam(row: DeveloperTeamRow): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(
			DeveloperTeams.insert({
				team_id: row.team_id,
				name: row.name,
				owner_user_id: row.owner_user_id,
				created_at: row.created_at,
				updated_at: row.updated_at,
			}),
		);
		await batch.execute();
	}

	async upsertMember(row: DeveloperTeamMemberRow): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(
			DeveloperTeamMembers.insert({
				team_id: row.team_id,
				user_id: row.user_id,
				role: row.role,
				created_at: row.created_at,
			}),
		);
		batch.addPrepared(
			DeveloperTeamMembersByUser.insert({
				user_id: row.user_id,
				team_id: row.team_id,
			}),
		);
		await batch.execute();
	}

	async deleteMember(teamId: TeamID, userId: UserID): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(DeveloperTeamMembers.deleteByPk({team_id: teamId, user_id: userId}));
		batch.addPrepared(DeveloperTeamMembersByUser.deleteByPk({user_id: userId, team_id: teamId}));
		await batch.execute();
	}

	async deleteTeam(teamId: TeamID, members: Array<DeveloperTeamMemberRow>): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(DeveloperTeams.deleteByPk({team_id: teamId}));
		for (const member of members) {
			batch.addPrepared(DeveloperTeamMembers.deleteByPk({team_id: teamId, user_id: member.user_id}));
			batch.addPrepared(
				DeveloperTeamMembersByUser.deleteByPk({user_id: member.user_id, team_id: teamId}),
			);
		}
		await batch.execute();
	}
}
