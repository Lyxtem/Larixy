// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ApiContext} from '@app/api/ApiContext';
import type {ApplicationID, TeamID, UserID} from '@app/api/BrandedTypes';
import {createTeamID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import {applicationIdToUserId} from '@app/api/BrandedTypes';
import type {ApplicationRow} from '@app/api/database/types/OAuth2Types';
import {EMPTY_USER_ROW, type UserRow} from '@app/api/database/types/UserTypes';
import type {GuildRepository} from '@app/api/guild/repositories/GuildRepository';
import {contentModerationService} from '@app/api/infrastructure/ContentModerationService';
import type {DiscriminatorService} from '@app/api/infrastructure/DiscriminatorService';
import type {EntityAssetService, PreparedAssetUpload} from '@app/api/infrastructure/EntityAssetService';
import type {UserCacheService} from '@app/api/infrastructure/UserCacheService';
import {Logger} from '@app/api/Logger';
import {profileSubstringBlocklistCache} from '@app/api/middleware/ProfileSubstringBlocklistCache';
import type {Application} from '@app/api/models/Application';
import type {User} from '@app/api/models/User';
import type {BotAuthService} from '@app/api/oauth/BotAuthService';
import type {ApplicationRepository} from '@app/api/oauth/repositories/ApplicationRepository';
import type {DeveloperTeamRepository} from '@app/api/oauth/repositories/DeveloperTeamRepository';
import {assertAccountNotLimited} from '@app/api/user/AccountLimit';
import {assertTierAllows, NO_TIER_CONTEXT} from '@app/api/user/AccountTier';
import {enforceLarixyTagChangeRateLimit} from '@app/api/user/LarixyTagChangeRateLimit';
import {dispatchUserUpdate, hasPartialUserFieldsChanged} from '@app/api/user/UserMappers';
import {runAllInOrder} from '@app/api/utils/ConcurrencyUtils';
import {randomBase64Url} from '@app/api/utils/SecretHash';
import {hashStoredSecret} from '@app/api/utils/StoredSecret';
import {generateRandomUsername} from '@app/api/utils/UsernameGenerator';
import {deriveUsernameFromDisplayName} from '@app/api/utils/UsernameSuggestionUtils';
import {TierGatedActions} from '@larixy/constants/src/AccountTierConstants';
import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {TeamRoleLevels, TeamRoles} from '@larixy/constants/src/DeveloperConstants';
import {
	DELETED_USER_GLOBAL_NAME,
	DELETED_USER_USERNAME,
	ProfileFieldPrivacyFlags,
	UserFlags,
} from '@larixy/constants/src/UserConstants';
import {ValidationErrorCodes} from '@larixy/constants/src/ValidationErrorCodes';
import {ContentBlockedError} from '@larixy/errors/src/domains/content/ContentBlockedError';
import {AccessDeniedError} from '@larixy/errors/src/domains/core/AccessDeniedError';
import {InputValidationError} from '@larixy/errors/src/domains/core/InputValidationError';
import {InternalServerError} from '@larixy/errors/src/domains/core/InternalServerError';
import {TeamNotFoundError} from '@larixy/errors/src/domains/developer/TeamNotFoundError';
import {BotUserNotFoundError} from '@larixy/errors/src/domains/oauth/BotUserNotFoundError';
import {UnknownApplicationError} from '@larixy/errors/src/domains/oauth/UnknownApplicationError';
import type {BotProfileUpdateRequest} from '@larixy/schema/src/domains/oauth/OAuthSchemas';

interface ApplicationServiceDeps {
	discriminatorService: DiscriminatorService;
	applicationRepository: ApplicationRepository;
	developerTeamRepository: DeveloperTeamRepository;
	botAuthService: BotAuthService;
	entityAssetService: EntityAssetService;
	userCacheService: UserCacheService;
	guildRepository: GuildRepository;
}

type ApplicationAccessLevel = 'read' | 'write' | 'manage' | 'owner';

const APPLICATION_ACCESS_LEVELS: Record<ApplicationAccessLevel, number> = {
	read: 1,
	write: 2,
	manage: 3,
	owner: 4,
};

const BOT_IMAGE_FIELDS = [
	{field: 'avatar', hash: 'avatar_hash', previousHash: 'avatarHash'},
	{field: 'banner', hash: 'banner_hash', previousHash: 'bannerHash'},
] as const;

class BotUserGenerationError extends InternalServerError {
	constructor() {
		super({code: APIErrorCodes.BOT_USER_GENERATION_FAILED});
		this.name = 'BotUserGenerationError';
	}
}

export class ApplicationService {
	constructor(
		private readonly apiContext: ApiContext,
		public readonly deps: ApplicationServiceDeps,
	) {}

	private async generateBotUsername(applicationName: string): Promise<{
		username: string;
		discriminator: number;
	}> {
		const preferredUsername = deriveUsernameFromDisplayName(applicationName);
		if (preferredUsername) {
			const discResult = await this.deps.discriminatorService.generateDiscriminator({
				username: preferredUsername,
			});
			if (discResult.available && discResult.discriminator !== -1) {
				return {username: preferredUsername, discriminator: discResult.discriminator};
			}
		}
		Logger.info(
			{applicationName, preferredUsername: preferredUsername ?? null},
			'Application name did not yield a usable bot username, falling back to random username',
		);
		for (let attempts = 0; attempts < 100; attempts++) {
			const randomUsername = generateRandomUsername();
			const randomDiscResult = await this.deps.discriminatorService.generateDiscriminator({
				username: randomUsername,
			});
			if (randomDiscResult.available && randomDiscResult.discriminator !== -1) {
				return {username: randomUsername, discriminator: randomDiscResult.discriminator};
			}
		}
		throw new BotUserGenerationError();
	}

	async createApplication(args: {
		ownerUserId: UserID;
		name: string;
		redirectUris?: Array<string>;
		botPublic?: boolean;
		botRequireCodeGrant?: boolean;
	}): Promise<{
		application: Application;
		botUser: User;
		botToken: string;
		clientSecret: string;
	}> {
		const initialRedirectUris = args.redirectUris ?? [];
		const appModCtx = {
			userId: args.ownerUserId,
			guildId: null,
			channelId: null,
			messageId: null,
			surface: 'app_asset' as const,
		};
		contentModerationService.scanText(args.name, appModCtx);
		for (const uri of initialRedirectUris) {
			contentModerationService.scanUrl(uri, {
				userId: args.ownerUserId,
				guildId: null,
				channelId: null,
				messageId: null,
				surface: 'oauth_redirect',
			});
		}
		const owner = await this.apiContext.services.users.findUniqueAssert(args.ownerUserId);
		assertAccountNotLimited(owner);
		const botIsPublic = args.botPublic ?? true;
		const botRequireCodeGrant = args.botRequireCodeGrant ?? false;
		assertTierAllows(owner, TierGatedActions.APPLICATION_CREATE, NO_TIER_CONTEXT);
		const applicationId: ApplicationID = (await this.apiContext.services.snowflake.generate()) as ApplicationID;
		const botUserId = applicationIdToUserId(applicationId);
		const {username, discriminator} = await this.generateBotUsername(args.name);
		if (profileSubstringBlocklistCache.containsBannedSubstring('username', username)) {
			throw new ContentBlockedError();
		}
		Logger.info(
			{
				applicationId: applicationId.toString(),
				botUserId: botUserId.toString(),
				username,
				discriminator,
				applicationName: args.name,
			},
			'Creating application with bot user',
		);
		const botUserRow: UserRow = {
			...EMPTY_USER_ROW,
			user_id: botUserId,
			username,
			discriminator,
			bot: true,
			system: false,
			authenticator_types: owner.authenticatorTypes ? new Set(owner.authenticatorTypes) : null,
			timezone_privacy_flags: ProfileFieldPrivacyFlags.EVERYONE,
			flags: 0n,
			version: 1,
		};
		const botUser = await this.apiContext.services.users.create(botUserRow);
		const {
			token: botToken,
			hash: botTokenHash,
			preview: botTokenPreview,
		} = this.deps.botAuthService.generateBotToken(applicationId);
		const botTokenCreatedAt = new Date();
		const clientSecret = randomBase64Url(32);
		const clientSecretHash = hashStoredSecret(clientSecret);
		const clientSecretCreatedAt = new Date();
		const applicationRow: ApplicationRow = {
			application_id: applicationId,
			owner_user_id: args.ownerUserId,
			name: args.name,
			bot_user_id: botUserId,
			bot_is_public: botIsPublic,
			bot_require_code_grant: botRequireCodeGrant,
			oauth2_redirect_uris: new Set<string>(initialRedirectUris),
			client_secret_hash: clientSecretHash,
			bot_token_hash: botTokenHash,
			bot_token_preview: botTokenPreview,
			bot_token_created_at: botTokenCreatedAt,
			client_secret_created_at: clientSecretCreatedAt,
		};
		const application = await this.deps.applicationRepository.upsertApplication(applicationRow);
		Logger.info(
			{applicationId: applicationId.toString(), botUserId: botUserId.toString()},
			'Successfully created application with bot user',
		);
		return {application, botUser, botToken, clientSecret};
	}

	async verifyOwnership(userId: UserID, applicationId: ApplicationID): Promise<Application> {
		return this.verifyAccess(userId, applicationId, 'owner');
	}

	/**
	 * Central access check for every application operation. Personal
	 * applications are only accessible to their owner. Team applications are
	 * accessible to team members according to their role: read_only can read,
	 * developer can also write, admin can also manage (delete, rotate
	 * credentials, transfer), and the team owner can do everything.
	 */
	async verifyAccess(
		userId: UserID,
		applicationId: ApplicationID,
		level: ApplicationAccessLevel,
	): Promise<Application> {
		const application = await this.deps.applicationRepository.getApplication(applicationId);
		if (!application) {
			throw new UnknownApplicationError();
		}
		if (application.teamId === null) {
			if (application.ownerUserId !== userId) {
				throw new AccessDeniedError();
			}
			return application;
		}
		const role = await this.deps.developerTeamRepository.getMemberRole(createTeamID(application.teamId), userId);
		if (role === null || TeamRoleLevels[role] < APPLICATION_ACCESS_LEVELS[level]) {
			throw new AccessDeniedError();
		}
		return application;
	}

	async transferApplication(args: {
		userId: UserID;
		applicationId: ApplicationID;
		teamId: TeamID | null;
	}): Promise<Application> {
		const application = await this.verifyAccess(args.userId, args.applicationId, 'manage');
		const targetTeamId = args.teamId;
		if (application.teamId === (targetTeamId as bigint | null)) {
			return application;
		}
		if (targetTeamId !== null) {
			const targetTeam = await this.deps.developerTeamRepository.getTeam(targetTeamId);
			if (!targetTeam) {
				throw new TeamNotFoundError();
			}
			const targetRole = await this.deps.developerTeamRepository.getMemberRole(targetTeamId, args.userId);
			if (targetRole === null || TeamRoleLevels[targetRole] < TeamRoleLevels[TeamRoles.ADMIN]) {
				throw new AccessDeniedError();
			}
		}
		const currentRow = application.toRow();
		const updatedRow: ApplicationRow = {
			...currentRow,
			team_id: targetTeamId,
			owner_user_id: targetTeamId === null ? args.userId : application.ownerUserId,
		};
		return this.deps.applicationRepository.upsertApplication(updatedRow, currentRow);
	}

	async updateApplication(args: {
		userId: UserID;
		applicationId: ApplicationID;
		name?: string;
		redirectUris?: Array<string>;
		botPublic?: boolean;
		botRequireCodeGrant?: boolean;
		description?: string | null;
		tags?: Array<string>;
		termsUrl?: string | null;
		privacyUrl?: string | null;
	}): Promise<Application> {
		const application = await this.verifyAccess(args.userId, args.applicationId, 'write');
		contentModerationService.scanText(args.name ?? null, {
			userId: args.userId,
			guildId: null,
			channelId: null,
			messageId: null,
			surface: 'app_asset',
		});
		if (args.description !== undefined) {
			contentModerationService.scanText(args.description, {
				userId: args.userId,
				guildId: null,
				channelId: null,
				messageId: null,
				surface: 'app_asset',
			});
		}
		if (args.redirectUris) {
			for (const uri of args.redirectUris) {
				contentModerationService.scanUrl(uri, {
					userId: args.userId,
					guildId: null,
					channelId: null,
					messageId: null,
					surface: 'oauth_redirect',
				});
			}
		}
		for (const url of [args.termsUrl, args.privacyUrl]) {
			if (url) {
				contentModerationService.scanUrl(url, {
					userId: args.userId,
					guildId: null,
					channelId: null,
					messageId: null,
					surface: 'oauth_redirect',
				});
			}
		}
		const currentRow = application.toRow();
		const updatedRow: ApplicationRow = {
			...currentRow,
			name: args.name ?? application.name,
			oauth2_redirect_uris: args.redirectUris ? new Set(args.redirectUris) : application.oauth2RedirectUris,
			bot_is_public: args.botPublic ?? application.botIsPublic,
			bot_require_code_grant: args.botRequireCodeGrant ?? application.botRequireCodeGrant,
			description: args.description !== undefined ? args.description : application.description,
			tags: args.tags !== undefined ? args.tags : application.tags,
			terms_url: args.termsUrl !== undefined ? args.termsUrl : application.termsUrl,
			privacy_url: args.privacyUrl !== undefined ? args.privacyUrl : application.privacyUrl,
		};
		return this.deps.applicationRepository.upsertApplication(updatedRow, currentRow);
	}

	async updateInstallSettings(args: {
		userId: UserID;
		applicationId: ApplicationID;
		contexts: Array<string>;
		scopes: Array<string>;
		permissions: string | null;
	}): Promise<Application> {
		const application = await this.verifyAccess(args.userId, args.applicationId, 'write');
		const currentRow = application.toRow();
		const updatedRow: ApplicationRow = {
			...currentRow,
			install_contexts: [...new Set(args.contexts)],
			install_scopes: [...new Set(args.scopes)],
			install_permissions: args.permissions,
		};
		return this.deps.applicationRepository.upsertApplication(updatedRow, currentRow);
	}

	async updateApplicationIcon(args: {
		userId: UserID;
		applicationId: ApplicationID;
		icon: string | null;
	}): Promise<Application> {
		const application = await this.verifyAccess(args.userId, args.applicationId, 'write');
		const prepared = await this.deps.entityAssetService.prepareAssetUpload({
			assetType: 'icon',
			entityType: 'user',
			entityId: application.applicationId,
			previousHash: application.iconHash,
			base64Image: args.icon,
			errorPath: 'icon',
		});
		const currentRow = application.toRow();
		const updatedRow: ApplicationRow = {
			...currentRow,
			icon_hash: prepared.newHash,
		};
		const updated = await this.deps.applicationRepository.upsertApplication(updatedRow, currentRow);
		await this.deps.entityAssetService.commitAssetChanges([prepared]);
		return updated;
	}

	async buildAuthorizationUrl(args: {
		userId: UserID;
		applicationId: ApplicationID;
		scope?: string;
		permissions?: string;
		redirectUri?: string;
		guildId?: bigint;
		disableGuildSelect?: boolean;
	}): Promise<string> {
		const application = await this.verifyAccess(args.userId, args.applicationId, 'read');
		if (args.redirectUri !== undefined && !application.oauth2RedirectUris.has(args.redirectUri)) {
			throw InputValidationError.create('redirect_uri', 'Redirect URI is not registered for this application');
		}
		const scopes =
			args.scope ??
			(application.installScopes.length > 0
				? application.installScopes.join(' ')
				: application.botUserId !== null
					? 'bot'
					: 'identify');
		const permissions = args.permissions ?? application.installPermissions ?? undefined;
		const url = new URL('/oauth2/authorize', new URL(Config.endpoints.webApp).origin);
		url.searchParams.set('client_id', application.applicationId.toString());
		url.searchParams.set('response_type', 'code');
		url.searchParams.set('scope', scopes);
		if (permissions !== undefined) {
			url.searchParams.set('permissions', permissions);
		}
		if (args.redirectUri !== undefined) {
			url.searchParams.set('redirect_uri', args.redirectUri);
		}
		if (args.guildId !== undefined) {
			url.searchParams.set('guild_id', args.guildId.toString());
		}
		if (args.disableGuildSelect) {
			url.searchParams.set('disable_guild_select', 'true');
		}
		return url.toString();
	}

	async deleteApplication(userId: UserID, applicationId: ApplicationID): Promise<void> {
		const application = await this.verifyAccess(userId, applicationId, 'manage');
		if (application.botUserId !== null) {
			const botUserId = application.botUserId!;
			const guildIds = await this.apiContext.services.users.getUserGuildIds(botUserId);
			await this.apiContext.services.users.deleteUserSecondaryIndices(botUserId);
			await this.apiContext.services.users.removeFromAllGuilds(botUserId);
			await this.apiContext.services.users.deleteAllRelationships(botUserId);
			await this.deps.guildRepository.deleteAllBansForUser(botUserId);
			for (const guildId of guildIds) {
				try {
					await this.apiContext.services.gateway.dispatchGuild({
						guildId,
						event: 'GUILD_MEMBER_REMOVE',
						data: {user: {id: botUserId.toString()}},
					});
					await this.apiContext.services.gateway.leaveGuild({userId: botUserId, guildId});
				} catch (error) {
					Logger.error(
						{
							error,
							applicationId: applicationId.toString(),
							botUserId: botUserId.toString(),
							guildId: guildId.toString(),
						},
						'Failed to dispatch guild removal for deleted bot',
					);
				}
			}
			const botUser = await this.apiContext.services.users.findUniqueAssert(botUserId);
			await this.apiContext.services.users.patchUpsert(
				botUserId,
				{
					username: DELETED_USER_USERNAME,
					global_name: DELETED_USER_GLOBAL_NAME,
					discriminator: 0,
					email: null,
					email_verified: false,
					password_hash: null,
					password_last_changed_at: null,
					totp_secret: null,
					authenticator_types: new Set(),
					avatar_hash: null,
					banner_hash: null,
					bio: null,
					pronouns: null,
					accent_color: null,
					timezone: null,
					timezone_privacy_flags: ProfileFieldPrivacyFlags.EVERYONE,
					date_of_birth: null,
					flags: UserFlags.DELETED,
					premium_type: null,
					premium_since: null,
					premium_until: null,
					premium_gift_extension_ends_at: null,
					stripe_customer_id: null,
					stripe_subscription_id: null,
					pending_deletion_at: null,
					deletion_reason_code: null,
					deletion_public_reason: null,
					deletion_audit_log_reason: null,
				},
				botUser.toRow(),
			);
			await this.deps.userCacheService.invalidateUserCache(botUserId);
			Logger.info(
				{
					applicationId: applicationId.toString(),
					botUserId: botUserId.toString(),
				},
				'Anonymized bot user associated with application',
			);
		}
		await this.deps.applicationRepository.deleteApplication(applicationId);
		Logger.info({applicationId: applicationId.toString()}, 'Successfully deleted application');
	}

	async rotateBotToken(
		userId: UserID,
		applicationId: ApplicationID,
	): Promise<{
		token: string;
		preview: string;
	}> {
		const application = await this.verifyAccess(userId, applicationId, 'manage');
		if (application.botUserId === null) {
			throw new BotUserNotFoundError();
		}
		const {token, hash, preview} = this.deps.botAuthService.generateBotToken(applicationId);
		const botTokenCreatedAt = new Date();
		const currentRow = application.toRow();
		const updatedRow: ApplicationRow = {
			...currentRow,
			bot_token_hash: hash,
			bot_token_preview: preview,
			bot_token_created_at: botTokenCreatedAt,
		};
		await this.deps.applicationRepository.upsertApplication(updatedRow, currentRow);
		Logger.info({applicationId: applicationId.toString()}, 'Successfully rotated bot token');
		const botUserId = application.botUserId;
		if (botUserId !== null) {
			await this.apiContext.services.gateway.terminateAllSessionsForUser({
				userId: botUserId,
			});
		}
		return {token, preview};
	}

	async rotateClientSecret(
		userId: UserID,
		applicationId: ApplicationID,
	): Promise<{
		clientSecret: string;
	}> {
		const application = await this.verifyAccess(userId, applicationId, 'manage');
		const clientSecret = randomBase64Url(32);
		const clientSecretHash = hashStoredSecret(clientSecret);
		const clientSecretCreatedAt = new Date();
		const currentRow = application.toRow();
		const updatedRow: ApplicationRow = {
			...currentRow,
			client_secret_hash: clientSecretHash,
			client_secret_created_at: clientSecretCreatedAt,
		};
		await this.deps.applicationRepository.upsertApplication(updatedRow, currentRow);
		Logger.info({applicationId: applicationId.toString()}, 'Successfully rotated client secret');
		return {clientSecret};
	}

	async updateBotProfile(
		userId: UserID,
		applicationId: ApplicationID,
		args: BotProfileUpdateRequest,
	): Promise<{
		user: User;
		application: Application;
	}> {
		const application = await this.verifyAccess(userId, applicationId, 'write');
		const botUserId = application.botUserId;
		if (botUserId === null) {
			throw new BotUserNotFoundError();
		}
		const botUser = await this.apiContext.services.users.findUnique(botUserId);
		if (!botUser) {
			throw new BotUserNotFoundError();
		}
		contentModerationService.scanText(args.bio ?? null, {
			userId: botUserId,
			guildId: null,
			channelId: null,
			messageId: null,
			surface: 'profile_field',
		});
		if (args.discriminator !== undefined && args.discriminator !== botUser.discriminator) {
			throw InputValidationError.fromCode('discriminator', ValidationErrorCodes.BOT_DISCRIMINATOR_CANNOT_BE_CHANGED);
		}
		const updates: Partial<UserRow> = {};
		const newUsername = args.username ?? botUser.username;
		const usernameChanged = args.username !== undefined && args.username !== botUser.username;
		if (usernameChanged) {
			const result = await this.deps.discriminatorService.resolveUsernameChange({
				currentUsername: botUser.username,
				currentDiscriminator: botUser.discriminator,
				newUsername,
			});
			if (result.username !== botUser.username) {
				updates.username = result.username;
			}
			if (result.discriminator !== botUser.discriminator) {
				updates.discriminator = result.discriminator;
			}
			if (profileSubstringBlocklistCache.containsBannedSubstring('username', result.username)) {
				throw new ContentBlockedError();
			}
			if (result.username !== botUser.username || result.discriminator !== botUser.discriminator) {
				await enforceLarixyTagChangeRateLimit({
					rateLimitService: this.apiContext.services.rateLimit,
					userId: botUserId,
					errorPath: 'username',
				});
			}
		}
		updates.global_name = null;
		if (args.bio !== undefined) {
			if (args.bio && profileSubstringBlocklistCache.containsBannedSubstring('bio', args.bio)) {
				throw new ContentBlockedError();
			}
			updates.bio = args.bio;
		}
		const preparedAssets = await this.prepareBotAssets(botUser, args, updates);
		let updatedUser: User;
		try {
			updatedUser = await this.apiContext.services.users.patchUpsert(botUserId, updates, botUser.toRow());
			if (args.bot_flags !== undefined) {
				const mask = UserFlags.FRIENDLY_BOT | UserFlags.FRIENDLY_BOT_MANUAL_APPROVAL;
				const botFlags = BigInt(args.bot_flags) & mask;
				updatedUser =
					(await this.apiContext.services.users.updateFlags(botUserId, (flags) => (flags & ~mask) | botFlags)) ??
					updatedUser;
			}
		} catch (err) {
			Logger.error(
				{error: err, applicationId: applicationId.toString(), botUserId: botUserId.toString()},
				'Bot profile update failed with unknown commit status; retaining uploaded assets',
			);
			throw err;
		}
		try {
			await runAllInOrder(
				[
					() =>
						this.apiContext.services.contactChangeLog.recordDiff({
							oldUser: botUser,
							newUser: updatedUser,
							reason: 'user_requested',
							actorUserId: userId,
						}),
					() => this.deps.entityAssetService.commitAssetChanges(preparedAssets),
					() => dispatchUserUpdate(this.apiContext.services.gateway, updatedUser),
					async () => {
						if (hasPartialUserFieldsChanged(botUser, updatedUser)) {
							await this.deps.userCacheService.setUserPartialResponseFromUser(updatedUser);
						}
					},
				],
				'Failed to finalize bot profile',
			);
		} catch (err) {
			Logger.error(
				{error: err, applicationId: applicationId.toString(), botUserId: botUserId.toString()},
				'Failed to finalize bot profile after successful DB update',
			);
			throw err;
		}
		Logger.info(
			{applicationId: applicationId.toString(), botUserId: botUserId.toString()},
			'Successfully updated bot profile',
		);
		return {
			user: updatedUser,
			application,
		};
	}

	private async prepareBotAssets(
		user: User,
		data: BotProfileUpdateRequest,
		updates: Partial<UserRow>,
	): Promise<Array<PreparedAssetUpload>> {
		const preparedAssets: Array<PreparedAssetUpload> = [];
		for (const {field, hash, previousHash} of BOT_IMAGE_FIELDS) {
			const image = data[field];
			if (image === undefined) continue;
			const prepared = await this.deps.entityAssetService.prepareAssetUpload({
				assetType: field,
				entityType: 'user',
				entityId: user.id,
				previousHash: user[previousHash],
				base64Image: image,
				errorPath: field,
			});
			updates[hash] = prepared.newHash;
			preparedAssets.push(prepared);
		}
		return preparedAssets;
	}
}
