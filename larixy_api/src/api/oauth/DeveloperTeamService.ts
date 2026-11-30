// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ApiContext} from '@app/api/ApiContext';
import {createTeamID, type TeamID, type UserID} from '@app/api/BrandedTypes';
import type {DeveloperTeamMemberRow, DeveloperTeamRow} from '@app/api/database/types/DeveloperTeamTypes';
import {contentModerationService} from '@app/api/infrastructure/ContentModerationService';
import type {ApplicationRepository} from '@app/api/oauth/repositories/ApplicationRepository';
import type {DeveloperTeamRepository} from '@app/api/oauth/repositories/DeveloperTeamRepository';
import {
	MAX_TEAM_MEMBERS,
	MAX_TEAMS_PER_USER,
	TeamRoleLevels,
	TeamRoles,
	type TeamRole,
} from '@larixy/constants/src/DeveloperConstants';
import {AccessDeniedError} from '@larixy/errors/src/domains/core/AccessDeniedError';
import {TeamAlreadyMemberError} from '@larixy/errors/src/domains/developer/TeamAlreadyMemberError';
import {TeamLimitReachedError} from '@larixy/errors/src/domains/developer/TeamLimitReachedError';
import {TeamMemberLimitReachedError} from '@larixy/errors/src/domains/developer/TeamMemberLimitReachedError';
import {TeamMemberNotFoundError} from '@larixy/errors/src/domains/developer/TeamMemberNotFoundError';
import {TeamNotFoundError} from '@larixy/errors/src/domains/developer/TeamNotFoundError';
import {UnknownUserError} from '@larixy/errors/src/domains/user/UnknownUserError';

export interface TeamWithRole {
	team: DeveloperTeamRow;
	role: TeamRole;
	memberCount: number;
}

export interface TeamDetail extends TeamWithRole {
	members: Array<DeveloperTeamMemberRow>;
}

export class DeveloperTeamService {
	constructor(
		private readonly apiContext: ApiContext,
		private readonly teamRepository: DeveloperTeamRepository,
		private readonly applicationRepository: ApplicationRepository,
	) {}

	async createTeam(userId: UserID, name: string): Promise<TeamDetail> {
		contentModerationService.scanText(name, {
			userId,
			guildId: null,
			channelId: null,
			messageId: null,
			surface: 'app_asset',
		});
		const existingTeamIds = await this.teamRepository.listTeamIdsByUser(userId);
		if (existingTeamIds.length >= MAX_TEAMS_PER_USER) {
			throw new TeamLimitReachedError();
		}
		const teamId = createTeamID(await this.apiContext.services.snowflake.generate());
		const now = new Date();
		const team: DeveloperTeamRow = {
			team_id: teamId,
			name,
			owner_user_id: userId,
			created_at: now,
			updated_at: now,
		};
		await this.teamRepository.upsertTeam(team);
		const ownerMember: DeveloperTeamMemberRow = {
			team_id: teamId,
			user_id: userId,
			role: TeamRoles.OWNER,
			created_at: now,
		};
		await this.teamRepository.upsertMember(ownerMember);
		return {team, role: TeamRoles.OWNER, memberCount: 1, members: [ownerMember]};
	}

	async listTeams(userId: UserID): Promise<Array<TeamWithRole>> {
		const teamIds = await this.teamRepository.listTeamIdsByUser(userId);
		const result: Array<TeamWithRole> = [];
		for (const teamId of teamIds) {
			const team = await this.teamRepository.getTeam(teamId);
			if (!team) {
				continue;
			}
			const role = await this.teamRepository.getMemberRole(teamId, userId);
			if (role === null) {
				continue;
			}
			const members = await this.teamRepository.listMembers(teamId);
			result.push({team, role, memberCount: members.length});
		}
		return result;
	}

	async getTeam(userId: UserID, teamId: TeamID): Promise<TeamDetail> {
		const {team, role} = await this.requireTeamRole(userId, teamId, TeamRoleLevels[TeamRoles.READ_ONLY]);
		const members = await this.teamRepository.listMembers(teamId);
		return {team, role, memberCount: members.length, members};
	}

	async updateTeam(userId: UserID, teamId: TeamID, name: string): Promise<TeamDetail> {
		const {team, role} = await this.requireTeamRole(userId, teamId, TeamRoleLevels[TeamRoles.ADMIN]);
		contentModerationService.scanText(name, {
			userId,
			guildId: null,
			channelId: null,
			messageId: null,
			surface: 'app_asset',
		});
		const updated: DeveloperTeamRow = {...team, name, updated_at: new Date()};
		await this.teamRepository.upsertTeam(updated);
		const members = await this.teamRepository.listMembers(teamId);
		return {team: updated, role, memberCount: members.length, members};
	}

	async deleteTeam(userId: UserID, teamId: TeamID): Promise<void> {
		const {team} = await this.requireTeamRole(userId, teamId, TeamRoleLevels[TeamRoles.OWNER]);
		const applications = await this.applicationRepository.listApplicationsByTeam(teamId);
		for (const application of applications) {
			const currentRow = application.toRow();
			await this.applicationRepository.upsertApplication(
				{...currentRow, team_id: null, owner_user_id: team.owner_user_id},
				currentRow,
			);
		}
		const members = await this.teamRepository.listMembers(teamId);
		await this.teamRepository.deleteTeam(teamId, members);
	}

	async addMember(userId: UserID, teamId: TeamID, targetUserId: UserID, role: TeamRole): Promise<TeamDetail> {
		const {team, role: actorRole} = await this.requireTeamRole(userId, teamId, TeamRoleLevels[TeamRoles.ADMIN]);
		const target = await this.apiContext.services.users.findUnique(targetUserId);
		if (!target) {
			throw new UnknownUserError();
		}
		const existingRole = await this.teamRepository.getMemberRole(teamId, targetUserId);
		if (existingRole !== null) {
			throw new TeamAlreadyMemberError();
		}
		const members = await this.teamRepository.listMembers(teamId);
		if (members.length >= MAX_TEAM_MEMBERS) {
			throw new TeamMemberLimitReachedError();
		}
		await this.teamRepository.upsertMember({
			team_id: teamId,
			user_id: targetUserId,
			role,
			created_at: new Date(),
		});
		const updatedMembers = await this.teamRepository.listMembers(teamId);
		return {team, role: actorRole, memberCount: updatedMembers.length, members: updatedMembers};
	}

	async updateMemberRole(
		userId: UserID,
		teamId: TeamID,
		targetUserId: UserID,
		role: TeamRole,
	): Promise<TeamDetail> {
		const {team, role: actorRole} = await this.requireTeamRole(userId, teamId, TeamRoleLevels[TeamRoles.ADMIN]);
		const member = await this.teamRepository.getMember(teamId, targetUserId);
		if (!member) {
			throw new TeamMemberNotFoundError();
		}
		if (member.role === TeamRoles.OWNER) {
			throw new AccessDeniedError();
		}
		if ((member.role === TeamRoles.ADMIN || role === TeamRoles.ADMIN) && actorRole !== TeamRoles.OWNER) {
			throw new AccessDeniedError();
		}
		await this.teamRepository.upsertMember({...member, role});
		const members = await this.teamRepository.listMembers(teamId);
		return {team, role: actorRole, memberCount: members.length, members};
	}

	async removeMember(userId: UserID, teamId: TeamID, targetUserId: UserID): Promise<TeamDetail> {
		const {team, role: actorRole} = await this.requireTeamRole(userId, teamId, TeamRoleLevels[TeamRoles.READ_ONLY]);
		const member = await this.teamRepository.getMember(teamId, targetUserId);
		if (!member) {
			throw new TeamMemberNotFoundError();
		}
		if (member.role === TeamRoles.OWNER) {
			throw new AccessDeniedError();
		}
		if (userId !== targetUserId) {
			if (TeamRoleLevels[actorRole] < TeamRoleLevels[TeamRoles.ADMIN]) {
				throw new AccessDeniedError();
			}
			if (member.role === TeamRoles.ADMIN && actorRole !== TeamRoles.OWNER) {
				throw new AccessDeniedError();
			}
		}
		await this.teamRepository.deleteMember(teamId, targetUserId);
		const members = await this.teamRepository.listMembers(teamId);
		return {team, role: actorRole, memberCount: members.length, members};
	}

	private async requireTeamRole(
		userId: UserID,
		teamId: TeamID,
		minLevel: number,
	): Promise<{team: DeveloperTeamRow; role: TeamRole}> {
		const team = await this.teamRepository.getTeam(teamId);
		if (!team) {
			throw new TeamNotFoundError();
		}
		const role = await this.teamRepository.getMemberRole(teamId, userId);
		if (role === null || TeamRoleLevels[role] < minLevel) {
			throw new AccessDeniedError();
		}
		return {team, role};
	}
}
