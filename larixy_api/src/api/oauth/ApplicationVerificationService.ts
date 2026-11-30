// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ApiContext} from '@app/api/ApiContext';
import {createTeamID, type ApplicationID, type UserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import {Application} from '@app/api/models/Application';
import type {ApplicationAnalyticsService} from '@app/api/oauth/ApplicationAnalyticsService';
import type {ApplicationService} from '@app/api/oauth/ApplicationService';
import type {ApplicationRepository} from '@app/api/oauth/repositories/ApplicationRepository';
import type {DeveloperTeamRepository} from '@app/api/oauth/repositories/DeveloperTeamRepository';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {ApplicationFlags} from '@larixy/constants/src/BotConstants';
import {UserFlags} from '@larixy/constants/src/UserConstants';
import type {ApplicationVerificationResponse} from '@larixy/schema/src/domains/oauth/OAuthSchemas';

interface ApplicationVerificationServiceDeps {
	applicationService: ApplicationService;
	applicationRepository: ApplicationRepository;
	analyticsService: ApplicationAnalyticsService;
	developerTeamRepository: DeveloperTeamRepository;
	userRepository: UserRepository;
}

/**
 * Verification by activity: an application is verified when its bot is a
 * member of at least `developer_program.verification_guild_threshold`
 * guilds. The state is evaluated lazily on read; once granted, verification
 * is sticky (it is never revoked automatically). Granting verification also
 * grants the developer flag to the owner (the team owner for team-owned
 * applications).
 */
export class ApplicationVerificationService {
	constructor(
		private readonly apiContext: ApiContext,
		private readonly deps: ApplicationVerificationServiceDeps,
	) {}

	async getVerification(userId: UserID, applicationId: ApplicationID): Promise<ApplicationVerificationResponse> {
		const application = await this.deps.applicationService.verifyAccess(userId, applicationId, 'read');
		const config = Config.developerProgram;
		const threshold = config.verificationGuildThreshold;
		const {guildCount} = application.botUserId
			? await this.deps.analyticsService.computeCounts(application.botUserId)
			: {guildCount: 0};
		let verified = (application.flags & ApplicationFlags.VERIFIED) !== 0;
		let verifiedAt = application.verifiedAt;
		if (config.enabled && !verified && guildCount >= threshold) {
			const now = new Date();
			const updated = new Application({
				...application.toRow(),
				flags: application.flags | ApplicationFlags.VERIFIED,
				verified_at: now,
			});
			await this.deps.applicationRepository.upsertApplication(updated.toRow(), application.toRow());
			verified = true;
			verifiedAt = now;
		}
		let badgeOwnerId = application.ownerUserId;
		if (application.teamId !== null) {
			const team = await this.deps.developerTeamRepository.getTeam(createTeamID(application.teamId));
			if (team) {
				badgeOwnerId = team.owner_user_id;
			}
		}
		let badgeGranted = false;
		if (verified) {
			const owner = await this.apiContext.services.users.findUnique(badgeOwnerId);
			badgeGranted = owner !== null && (owner.flags & UserFlags.DEVELOPER) !== 0n;
			if (config.enabled && !badgeGranted) {
				await this.deps.userRepository.updateFlags(badgeOwnerId, (flags) => flags | UserFlags.DEVELOPER);
				badgeGranted = true;
			}
		}
		return {
			guild_count: guildCount,
			threshold,
			verified,
			verified_at: verifiedAt?.toISOString() ?? null,
			badge_granted: badgeGranted,
		};
	}
}
