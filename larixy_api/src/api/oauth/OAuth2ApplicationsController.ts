// SPDX-License-Identifier: AGPL-3.0-or-later

import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {CaptchaMiddleware} from '@app/api/middleware/CaptchaMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {jsonAssetBodyLimit, RequestBodyLimit} from '@app/api/middleware/RequestBodyLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {SudoModeMiddleware} from '@app/api/middleware/SudoModeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {SudoVerificationSchema} from '@larixy/schema/src/domains/auth/AuthSchemas';
import {ApplicationIdParam} from '@larixy/schema/src/domains/common/CommonParamSchemas';
import {createApplicationID, createTeamID} from '@app/api/BrandedTypes';
import {
	ApplicationAnalyticsResponse,
	ApplicationVerificationResponse,
	ApplicationAuthorizationUrlRequest,
	ApplicationAuthorizationUrlResponse,
	ApplicationCreateRequest,
	ApplicationIconUpdateRequest,
	ApplicationInstallSettingsRequest,
	ApplicationListResponse,
	ApplicationResponse,
	ApplicationUpdateRequest,
	BotProfileResponse,
	BotProfileUpdateRequest,
	OAuth2ApplicationsMeResponse,
} from '@larixy/schema/src/domains/oauth/OAuthSchemas';
import {DirectoryListingResponse} from '@larixy/schema/src/domains/developer/ApplicationDirectorySchemas';
import {ApplicationTransferRequest} from '@larixy/schema/src/domains/developer/DeveloperTeamSchemas';
import type {Context} from 'hono';

export function OAuth2ApplicationsController(app: HonoApp) {
	const listApplicationsHandler = async (ctx: Context<HonoEnv>) => {
		const userId = ctx.get('user').id;
		const response = await ctx.get('oauth2ApplicationsRequestService').listApplications(userId);
		return ctx.json(response);
	};
	const applicationsMeHandler = async (ctx: Context<HonoEnv>) => {
		if (ctx.get('authTokenType') === 'bot') {
			const response = await ctx
				.get('oauth2RequestService')
				.getApplicationsMe(ctx.req.header('authorization') ?? undefined);
			return ctx.json(response);
		}
		return listApplicationsHandler(ctx);
	};
	app.get(
		'/users/@me/applications',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENTS_LIST),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'list_user_applications',
			summary: 'List user applications',
			responseSchema: ApplicationListResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Lists all OAuth2 applications owned by the authenticated user. Includes application credentials, metadata, and configuration.',
		}),
		listApplicationsHandler,
	);
	app.get(
		'/oauth2/applications/@me',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENTS_LIST),
		LoginRequired,
		OpenAPI({
			operationId: 'get_oauth_applications_me',
			summary: 'Get current applications endpoint',
			responseSchema: OAuth2ApplicationsMeResponse,
			statusCode: 200,
			security: ['botToken', 'bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'For user tokens, lists all OAuth2 applications owned by the authenticated user. For bot tokens, returns the bot application object.',
		}),
		applicationsMeHandler,
	);
	app.post(
		'/oauth2/applications',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_CREATE),
		LoginRequired,
		DefaultUserOnly,
		CaptchaMiddleware,
		Validator('json', ApplicationCreateRequest),
		OpenAPI({
			operationId: 'create_oauth_application',
			summary: 'Create OAuth2 application',
			responseSchema: ApplicationResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Creates a new bot-backed OAuth2 application (client). Requires a solved captcha challenge (X-Captcha-Token). Returns client credentials including ID and secret. Application can be used for authorization flows and API access.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const body = ctx.req.valid('json');
			const response = await ctx.get('oauth2ApplicationsRequestService').createApplication(userId, body);
			return ctx.json(response);
		},
	);
	app.get(
		'/oauth2/applications/:id',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENTS_LIST),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		OpenAPI({
			operationId: 'get_oauth_application',
			summary: 'Get application',
			responseSchema: ApplicationResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Retrieves details of a specific OAuth2 application owned by the user. Returns full application configuration and credentials.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const response = await ctx
				.get('oauth2ApplicationsRequestService')
				.getApplication(userId, ctx.req.valid('param').id);
			return ctx.json(response);
		},
	);
	app.patch(
		'/oauth2/applications/:id',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_UPDATE),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		Validator('json', ApplicationUpdateRequest),
		OpenAPI({
			operationId: 'update_oauth_application',
			summary: 'Update application',
			responseSchema: ApplicationResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Modifies OAuth2 application configuration such as name, description, and redirect URIs. Does not rotate credentials.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const body = ctx.req.valid('json');
			const response = await ctx
				.get('oauth2ApplicationsRequestService')
				.updateApplication(userId, ctx.req.valid('param').id, body);
			return ctx.json(response);
		},
	);
	app.delete(
		'/oauth2/applications/:id',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_DELETE),
		LoginRequired,
		DefaultUserOnly,
		SudoModeMiddleware,
		Validator('param', ApplicationIdParam),
		Validator('json', SudoVerificationSchema),
		OpenAPI({
			operationId: 'delete_oauth_application',
			summary: 'Delete application',
			responseSchema: null,
			statusCode: 204,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Permanently deletes an OAuth2 application. Requires sudo mode authentication. Invalidates all issued tokens and revokes all user authorizations.',
		}),
		async (ctx) => {
			const user = ctx.get('user');
			const body = ctx.req.valid('json');
			await ctx.get('oauth2ApplicationsRequestService').deleteApplication({
				ctx,
				userId: user.id,
				body,
				applicationId: ctx.req.valid('param').id,
			});
			return ctx.body(null, 204);
		},
	);
	app.get(
		'/oauth2/applications/:id/analytics',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENTS_LIST),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		OpenAPI({
			operationId: 'get_application_analytics',
			summary: 'Get application analytics',
			responseSchema: ApplicationAnalyticsResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Returns the current guild and user counts for the application, the guild count change over the last 7 days, and the daily series of the last 30 days from the daily snapshots.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const response = await ctx
				.get('applicationAnalyticsService')
				.getAnalytics(userId, createApplicationID(ctx.req.valid('param').id));
			return ctx.json(response);
		},
	);
	app.get(
		'/oauth2/applications/:id/verification',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENTS_LIST),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		OpenAPI({
			operationId: 'get_application_verification',
			summary: 'Get application verification state',
			responseSchema: ApplicationVerificationResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Returns the verification-by-activity state of the application. Reading the state evaluates it: an application whose bot is in at least the configured number of guilds becomes verified and its owner receives the developer flag. Verification is never revoked automatically.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const response = await ctx
				.get('applicationVerificationService')
				.getVerification(userId, createApplicationID(ctx.req.valid('param').id));
			return ctx.json(response);
		},
	);
	app.get(
		'/oauth2/applications/:id/directory',
		RateLimitMiddleware(RateLimitConfigs.DIRECTORY_LISTING_STATE),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		OpenAPI({
			operationId: 'get_application_directory_listing',
			summary: 'Get application directory listing state',
			responseSchema: DirectoryListingResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Returns the directory listing state of the application and its completeness checklist. Applications that were never submitted report the draft state.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const response = await ctx
				.get('applicationDirectoryService')
				.getListingState(userId, createApplicationID(ctx.req.valid('param').id));
			return ctx.json(response);
		},
	);
	app.post(
		'/oauth2/applications/:id/directory/submit',
		RateLimitMiddleware(RateLimitConfigs.DIRECTORY_LISTING_ACTION),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		OpenAPI({
			operationId: 'submit_application_directory_listing',
			summary: 'Submit application directory listing for review',
			responseSchema: DirectoryListingResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Submits the directory listing for manual review. The application profile must be complete (description, at least one tag, terms and privacy URLs) and the bot must be public.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const response = await ctx
				.get('applicationDirectoryService')
				.submitListing(userId, createApplicationID(ctx.req.valid('param').id));
			return ctx.json(response);
		},
	);
	app.post(
		'/oauth2/applications/:id/directory/unlist',
		RateLimitMiddleware(RateLimitConfigs.DIRECTORY_LISTING_ACTION),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		OpenAPI({
			operationId: 'unlist_application_directory_listing',
			summary: 'Withdraw application directory listing',
			responseSchema: DirectoryListingResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description: 'Withdraws the directory listing of the application at any state.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const response = await ctx
				.get('applicationDirectoryService')
				.unlist(userId, createApplicationID(ctx.req.valid('param').id));
			return ctx.json(response);
		},
	);
	app.patch(
		'/oauth2/applications/:id/owner',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_UPDATE),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		Validator('json', ApplicationTransferRequest),
		OpenAPI({
			operationId: 'transfer_application_owner',
			summary: 'Transfer an application to a team or back to a personal account',
			responseSchema: ApplicationResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Moves an application between a personal account and a developer team. Requires the manage level on the application and the admin role in the destination team. Setting team_id to null moves the application to the personal account of the caller.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const body = ctx.req.valid('json');
			const response = await ctx
				.get('oauth2ApplicationsRequestService')
				.transferApplication(userId, ctx.req.valid('param').id, body.team_id ? createTeamID(body.team_id) : null);
			return ctx.json(response);
		},
	);
	app.put(
		'/oauth2/applications/:id/installation',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_UPDATE),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		Validator('json', ApplicationInstallSettingsRequest),
		OpenAPI({
			operationId: 'update_application_installation',
			summary: 'Update application installation settings',
			responseSchema: ApplicationResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Replaces the default installation settings of an application: the installation contexts, the default OAuth2 scopes, and the default bot permissions used to build install links.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const body = ctx.req.valid('json');
			const response = await ctx
				.get('oauth2ApplicationsRequestService')
				.updateInstallSettings(userId, ctx.req.valid('param').id, body);
			return ctx.json(response);
		},
	);
	app.post(
		'/oauth2/applications/:id/icon',
		RequestBodyLimit(jsonAssetBodyLimit({guild_icon: 1})),
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_UPDATE),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		Validator('json', ApplicationIconUpdateRequest),
		OpenAPI({
			operationId: 'update_application_icon',
			summary: 'Update application icon',
			responseSchema: ApplicationResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Sets or removes the icon of the application itself, independent from the bot user avatar.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const body = ctx.req.valid('json');
			const response = await ctx
				.get('oauth2ApplicationsRequestService')
				.updateApplicationIcon(userId, ctx.req.valid('param').id, body);
			return ctx.json(response);
		},
	);
	app.post(
		'/oauth2/applications/:id/authorization-url',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENTS_LIST),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		Validator('json', ApplicationAuthorizationUrlRequest),
		OpenAPI({
			operationId: 'generate_application_authorization_url',
			summary: 'Generate an OAuth2 authorization URL',
			responseSchema: ApplicationAuthorizationUrlResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Builds an OAuth2 authorization URL for the application. Any omitted parameter falls back to the persisted installation settings. A provided redirect URI must be one of the registered redirect URIs.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const body = ctx.req.valid('json');
			const response = await ctx
				.get('oauth2ApplicationsRequestService')
				.buildAuthorizationUrl(userId, ctx.req.valid('param').id, body);
			return ctx.json(response);
		},
	);
	app.patch(
		'/oauth2/applications/:id/bot',
		RequestBodyLimit(jsonAssetBodyLimit({avatar: 1, banner: 1})),
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_UPDATE),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', ApplicationIdParam),
		Validator('json', BotProfileUpdateRequest),
		OpenAPI({
			operationId: 'update_bot_profile',
			summary: 'Update bot profile',
			responseSchema: BotProfileResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Modifies bot profile information such as name, avatar, and status. Changes apply to the bot account associated with this OAuth2 application.',
		}),
		async (ctx) => {
			const userId = ctx.get('user').id;
			const body = ctx.req.valid('json');
			const response = await ctx
				.get('oauth2ApplicationsRequestService')
				.updateBotProfile(userId, ctx.req.valid('param').id, body);
			return ctx.json(response);
		},
	);
}
