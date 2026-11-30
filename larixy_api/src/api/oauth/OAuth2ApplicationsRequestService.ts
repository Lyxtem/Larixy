// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ApiContext} from '@app/api/ApiContext';
import type {SudoVerificationBody} from '@app/api/auth/services/SudoVerificationService';
import {requireSudoMode} from '@app/api/auth/services/SudoVerificationService';
import {createApplicationID, createTeamID, type TeamID, type UserID} from '@app/api/BrandedTypes';
import type {Application} from '@app/api/models/Application';
import type {ApplicationService} from '@app/api/oauth/ApplicationService';
import {findBotUser, mapApplicationToResponse, mapBotProfileToResponse} from '@app/api/oauth/OAuth2Mappers';
import type {ApplicationRepository} from '@app/api/oauth/repositories/ApplicationRepository';
import type {DeveloperTeamRepository} from '@app/api/oauth/repositories/DeveloperTeamRepository';
import {TeamRoles, type TeamRole} from '@larixy/constants/src/DeveloperConstants';
import {MAX_APPLICATIONS_PER_USER} from '@larixy/constants/src/LimitConstants';
import {MaxApplicationsError} from '@larixy/errors/src/domains/oauth/MaxApplicationsError';
import type {
	ApplicationAuthorizationUrlRequest,
	ApplicationCreateRequest,
	ApplicationIconUpdateRequest,
	ApplicationInstallSettingsRequest,
	ApplicationUpdateRequest,
	BotProfileResponse,
	BotProfileUpdateRequest,
} from '@larixy/schema/src/domains/oauth/OAuthSchemas';
import type {Context} from 'hono';

export class OAuth2ApplicationsRequestService {
	constructor(
		private readonly apiContext: ApiContext,
		private readonly applicationService: ApplicationService,
		private readonly applicationRepository: ApplicationRepository,
		private readonly developerTeamRepository: DeveloperTeamRepository,
	) {}

	private async resolveRole(userId: UserID, application: Application): Promise<TeamRole> {
		if (application.teamId === null) {
			return TeamRoles.OWNER;
		}
		const role = await this.developerTeamRepository.getMemberRole(createTeamID(application.teamId), userId);
		return role ?? TeamRoles.READ_ONLY;
	}

	async listApplications(userId: UserID) {
		const byId = new Map<string, {application: Application; role: TeamRole}>();
		const own = await this.applicationRepository.listApplicationsByOwner(userId);
		for (const application of own) {
			if (application.teamId === null) {
				byId.set(application.applicationId.toString(), {application, role: TeamRoles.OWNER});
			} else {
				const role = await this.developerTeamRepository.getMemberRole(
					createTeamID(application.teamId),
					userId,
				);
				if (role !== null) {
					byId.set(application.applicationId.toString(), {application, role});
				}
			}
		}
		const teamIds = await this.developerTeamRepository.listTeamIdsByUser(userId);
		for (const teamId of teamIds) {
			const role = await this.developerTeamRepository.getMemberRole(teamId, userId);
			if (role === null) {
				continue;
			}
			const teamApplications = await this.applicationRepository.listApplicationsByTeam(teamId);
			for (const application of teamApplications) {
				if (!byId.has(application.applicationId.toString())) {
					byId.set(application.applicationId.toString(), {application, role});
				}
			}
		}
		return Promise.all(
			[...byId.values()].map(async ({application, role}) =>
				mapApplicationToResponse(application, {
					botUser: await findBotUser(this.apiContext.services.users, application),
					myRole: role,
				}),
			),
		);
	}

	async createApplication(userId: UserID, body: ApplicationCreateRequest) {
		const existingApps = await this.applicationRepository.listApplicationsByOwner(userId);
		if (existingApps.length >= MAX_APPLICATIONS_PER_USER) {
			throw new MaxApplicationsError(MAX_APPLICATIONS_PER_USER);
		}
		const result = await this.applicationService.createApplication({
			ownerUserId: userId,
			name: body.name,
			redirectUris: body.redirect_uris,
			botPublic: body.bot_public,
			botRequireCodeGrant: body.bot_require_code_grant,
		});
		return mapApplicationToResponse(result.application, {
			botUser: result.botUser,
			botToken: result.botToken,
			clientSecret: result.clientSecret,
		});
	}

	async getApplication(userId: UserID, applicationId: bigint) {
		const application = await this.applicationService.verifyAccess(
			userId,
			createApplicationID(applicationId),
			'read',
		);
		return mapApplicationToResponse(application, {
			botUser: await findBotUser(this.apiContext.services.users, application),
			myRole: await this.resolveRole(userId, application),
		});
	}

	async transferApplication(userId: UserID, applicationId: bigint, teamId: TeamID | null) {
		const updated = await this.applicationService.transferApplication({
			userId,
			applicationId: createApplicationID(applicationId),
			teamId,
		});
		return mapApplicationToResponse(updated, {
			botUser: await findBotUser(this.apiContext.services.users, updated),
			myRole: await this.resolveRole(userId, updated),
		});
	}

	async updateApplication(userId: UserID, applicationId: bigint, body: ApplicationUpdateRequest) {
		const updated = await this.applicationService.updateApplication({
			userId,
			applicationId: createApplicationID(applicationId),
			name: body.name,
			redirectUris: body.redirect_uris,
			botPublic: body.bot_public,
			botRequireCodeGrant: body.bot_require_code_grant,
			description: body.description,
			tags: body.tags,
			termsUrl: body.terms_of_service_url,
			privacyUrl: body.privacy_policy_url,
		});
		return mapApplicationToResponse(updated, {
			botUser: await findBotUser(this.apiContext.services.users, updated),
			myRole: await this.resolveRole(userId, updated),
		});
	}

	async updateInstallSettings(userId: UserID, applicationId: bigint, body: ApplicationInstallSettingsRequest) {
		const updated = await this.applicationService.updateInstallSettings({
			userId,
			applicationId: createApplicationID(applicationId),
			contexts: body.contexts,
			scopes: body.scopes,
			permissions: body.permissions,
		});
		return mapApplicationToResponse(updated, {
			botUser: await findBotUser(this.apiContext.services.users, updated),
			myRole: await this.resolveRole(userId, updated),
		});
	}

	async updateApplicationIcon(userId: UserID, applicationId: bigint, body: ApplicationIconUpdateRequest) {
		const updated = await this.applicationService.updateApplicationIcon({
			userId,
			applicationId: createApplicationID(applicationId),
			icon: body.icon ?? null,
		});
		return mapApplicationToResponse(updated, {
			botUser: await findBotUser(this.apiContext.services.users, updated),
			myRole: await this.resolveRole(userId, updated),
		});
	}

	async buildAuthorizationUrl(userId: UserID, applicationId: bigint, body: ApplicationAuthorizationUrlRequest) {
		const url = await this.applicationService.buildAuthorizationUrl({
			userId,
			applicationId: createApplicationID(applicationId),
			scope: body.scope,
			permissions: body.permissions,
			redirectUri: body.redirect_uri,
			guildId: body.guild_id,
			disableGuildSelect: body.disable_guild_select,
		});
		return {url};
	}

	async deleteApplication(params: {
		ctx: Context;
		userId: UserID;
		body: SudoVerificationBody;
		applicationId: bigint;
	}): Promise<void> {
		await requireSudoMode(params.ctx, params.ctx.get('user'), params.body);
		await this.applicationService.deleteApplication(params.userId, createApplicationID(params.applicationId));
	}

	async updateBotProfile(
		userId: UserID,
		applicationId: bigint,
		body: BotProfileUpdateRequest,
	): Promise<BotProfileResponse> {
		const result = await this.applicationService.updateBotProfile(userId, createApplicationID(applicationId), body);
		return mapBotProfileToResponse(result.user);
	}
}
