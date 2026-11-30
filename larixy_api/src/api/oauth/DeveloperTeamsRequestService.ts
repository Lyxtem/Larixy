// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ApiContext} from '@app/api/ApiContext';
import {createTeamID, createUserID, type UserID} from '@app/api/BrandedTypes';
import type {DeveloperTeamMemberRow} from '@app/api/database/types/DeveloperTeamTypes';
import type {DeveloperTeamService, TeamDetail, TeamWithRole} from '@app/api/oauth/DeveloperTeamService';
import {mapUserToPartialResponse} from '@app/api/user/UserMappers';
import type {TeamRole} from '@larixy/constants/src/DeveloperConstants';
import type {
	TeamMemberAddRequest,
	TeamMemberResponse,
	TeamResponse,
} from '@larixy/schema/src/domains/developer/DeveloperTeamSchemas';

export class DeveloperTeamsRequestService {
	constructor(
		private readonly apiContext: ApiContext,
		private readonly developerTeamService: DeveloperTeamService,
	) {}

	async createTeam(userId: UserID, name: string): Promise<TeamResponse> {
		const detail = await this.developerTeamService.createTeam(userId, name);
		return this.mapDetail(detail);
	}

	async listTeams(userId: UserID): Promise<Array<TeamResponse>> {
		const teams = await this.developerTeamService.listTeams(userId);
		return Promise.all(teams.map((entry) => this.mapSummary(entry)));
	}

	async getTeam(userId: UserID, teamId: bigint): Promise<TeamResponse> {
		const detail = await this.developerTeamService.getTeam(userId, createTeamID(teamId));
		return this.mapDetail(detail);
	}

	async updateTeam(userId: UserID, teamId: bigint, name: string): Promise<TeamResponse> {
		const detail = await this.developerTeamService.updateTeam(userId, createTeamID(teamId), name);
		return this.mapDetail(detail);
	}

	async deleteTeam(userId: UserID, teamId: bigint): Promise<void> {
		await this.developerTeamService.deleteTeam(userId, createTeamID(teamId));
	}

	async addMember(userId: UserID, teamId: bigint, body: TeamMemberAddRequest): Promise<TeamResponse> {
		const detail = await this.developerTeamService.addMember(
			userId,
			createTeamID(teamId),
			createUserID(body.user_id),
			body.role as TeamRole,
		);
		return this.mapDetail(detail);
	}

	async updateMemberRole(
		userId: UserID,
		teamId: bigint,
		targetUserId: bigint,
		role: TeamRole,
	): Promise<TeamResponse> {
		const detail = await this.developerTeamService.updateMemberRole(
			userId,
			createTeamID(teamId),
			createUserID(targetUserId),
			role,
		);
		return this.mapDetail(detail);
	}

	async removeMember(userId: UserID, teamId: bigint, targetUserId: bigint): Promise<TeamResponse> {
		const detail = await this.developerTeamService.removeMember(
			userId,
			createTeamID(teamId),
			createUserID(targetUserId),
		);
		return this.mapDetail(detail);
	}

	private async mapSummary(entry: TeamWithRole): Promise<TeamResponse> {
		return {
			id: entry.team.team_id.toString(),
			name: entry.team.name,
			owner_id: entry.team.owner_user_id.toString(),
			my_role: entry.role,
			member_count: entry.memberCount,
			created_at: entry.team.created_at.toISOString(),
		};
	}

	private async mapDetail(detail: TeamDetail): Promise<TeamResponse> {
		const members = await Promise.all(detail.members.map((member) => this.mapMember(member)));
		return {
			id: detail.team.team_id.toString(),
			name: detail.team.name,
			owner_id: detail.team.owner_user_id.toString(),
			my_role: detail.role,
			member_count: detail.memberCount,
			members,
			created_at: detail.team.created_at.toISOString(),
		};
	}

	private async mapMember(member: DeveloperTeamMemberRow): Promise<TeamMemberResponse> {
		const user = await this.apiContext.services.users.findUnique(member.user_id);
		return {
			user: user
				? mapUserToPartialResponse(user)
				: {
						id: member.user_id.toString(),
						username: 'Unknown User',
						discriminator: '0000',
						global_name: null,
						avatar: null,
						avatar_color: null,
						flags: 0,
					},
			role: member.role as TeamRole,
			joined_at: member.created_at.toISOString(),
		};
	}
}
