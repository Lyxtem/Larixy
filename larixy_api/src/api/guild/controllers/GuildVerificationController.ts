// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import type {GuildVerificationApplicationRow} from '@app/api/database/types/GuildVerificationApplicationTypes';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {Permissions} from '@larixy/constants/src/ChannelConstants';
import {VerificationProgramDisabledError} from '@larixy/errors/src/domains/verification/VerificationProgramDisabledError';
import {GuildIdParam} from '@larixy/schema/src/domains/common/CommonParamSchemas';
import {
	GuildVerificationApplicationResponse,
	GuildVerificationStatusResponse,
	VerificationApplicationRequest,
} from '@larixy/schema/src/domains/verification/VerificationSchemas';

export function ensureVerificationProgramEnabled(): void {
	if (!Config.verificationProgram.enabled) {
		throw new VerificationProgramDisabledError();
	}
}

export function mapGuildVerificationApplicationToResponse(row: GuildVerificationApplicationRow) {
	return {
		guild_id: row.guild_id.toString(),
		status: row.status,
		entity_type: row.entity_type,
		entity_name: row.entity_name,
		about: row.about,
		audience: row.audience,
		website: row.website ?? null,
		social_links: row.social_links ?? [],
		applied_at: row.applied_at.toISOString(),
		reviewed_at: row.reviewed_at?.toISOString() ?? null,
		review_reason: row.review_reason ?? null,
	};
}

export function GuildVerificationController(app: HonoApp) {
	app.get(
		'/guilds/:guild_id/verification',
		RateLimitMiddleware(RateLimitConfigs.VERIFICATION_STATUS),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		OpenAPI({
			operationId: 'get_guild_verification_status',
			summary: 'Get verification status for a guild',
			description:
				'Returns the current verification application, whether the guild is verified, and whether a new application can be submitted. Requires MANAGE_GUILD permission.',
			responseSchema: GuildVerificationStatusResponse,
			statusCode: 200,
			security: ['sessionToken', 'bearerToken'],
			tags: ['Verification'],
		}),
		async (ctx) => {
			ensureVerificationProgramEnabled();
			const user = ctx.get('user');
			const {guild_id} = ctx.req.valid('param');
			const guildId = createGuildID(guild_id);
			const {checkPermission} = await ctx.get('guildService').getGuildAuthenticated({userId: user.id, guildId});
			await checkPermission(Permissions.MANAGE_GUILD);
			const status = await ctx.get('guildVerificationService').getStatus(guildId);
			return ctx.json({
				application: status.application ? mapGuildVerificationApplicationToResponse(status.application) : null,
				verified: status.verified,
				can_apply: status.canApply,
				reapply_available_at: status.reapplyAvailableAt?.toISOString() ?? null,
				requirements: status.requirements,
			});
		},
	);
	app.post(
		'/guilds/:guild_id/verification/apply',
		RateLimitMiddleware(RateLimitConfigs.VERIFICATION_APPLY),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', VerificationApplicationRequest),
		OpenAPI({
			operationId: 'apply_for_guild_verification',
			summary: 'Apply for guild verification',
			description:
				'Submit a verification application for a guild. Only the guild owner can apply. Requires MANAGE_GUILD permission.',
			responseSchema: GuildVerificationApplicationResponse,
			statusCode: 200,
			security: ['sessionToken', 'bearerToken'],
			tags: ['Verification'],
		}),
		async (ctx) => {
			ensureVerificationProgramEnabled();
			const user = ctx.get('user');
			const {guild_id} = ctx.req.valid('param');
			const guildId = createGuildID(guild_id);
			const data = ctx.req.valid('json');
			const {checkPermission} = await ctx.get('guildService').getGuildAuthenticated({userId: user.id, guildId});
			await checkPermission(Permissions.MANAGE_GUILD);
			const row = await ctx.get('guildVerificationService').apply({
				guildId,
				userId: user.id,
				data: {
					entityType: data.entity_type,
					entityName: data.entity_name,
					about: data.about,
					audience: data.audience,
					website: data.website,
					socialLinks: data.social_links,
				},
			});
			return ctx.json(mapGuildVerificationApplicationToResponse(row));
		},
	);
	app.delete(
		'/guilds/:guild_id/verification',
		RateLimitMiddleware(RateLimitConfigs.VERIFICATION_APPLY),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		OpenAPI({
			operationId: 'withdraw_guild_verification_application',
			summary: 'Withdraw a guild verification application',
			description:
				'Withdraw a pending verification application. Reviewed applications and the VERIFIED feature can only be changed by an administrator. Requires MANAGE_GUILD permission.',
			responseSchema: null,
			statusCode: 204,
			security: ['sessionToken', 'bearerToken'],
			tags: ['Verification'],
		}),
		async (ctx) => {
			ensureVerificationProgramEnabled();
			const user = ctx.get('user');
			const {guild_id} = ctx.req.valid('param');
			const guildId = createGuildID(guild_id);
			const {checkPermission} = await ctx.get('guildService').getGuildAuthenticated({userId: user.id, guildId});
			await checkPermission(Permissions.MANAGE_GUILD);
			await ctx.get('guildVerificationService').withdraw({guildId});
			return ctx.body(null, 204);
		},
	);
}
