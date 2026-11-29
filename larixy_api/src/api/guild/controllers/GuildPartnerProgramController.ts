// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import type {GuildPartnerApplicationRow} from '@app/api/database/types/GuildPartnerApplicationTypes';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {Permissions} from '@larixy/constants/src/ChannelConstants';
import {PartnerProgramDisabledError} from '@larixy/errors/src/domains/partner/PartnerProgramDisabledError';
import {GuildIdParam} from '@larixy/schema/src/domains/common/CommonParamSchemas';
import {
	PartnerProgramApplicationRequest,
	PartnerProgramApplicationResponse,
	PartnerProgramOverviewResponse,
} from '@larixy/schema/src/domains/guild/GuildPartnerProgramSchemas';

function ensurePartnerProgramEnabled(): void {
	if (!Config.partnerProgram.enabled) {
		throw new PartnerProgramDisabledError();
	}
}

function mapApplicationRowToResponse(row: GuildPartnerApplicationRow) {
	return {
		guild_id: row.guild_id.toString(),
		status: row.status,
		community_type: row.community_type,
		about: row.about,
		website: row.website ?? null,
		social_links: row.social_links ?? [],
		why_partner: row.why_partner,
		metrics_snapshot: row.metrics_snapshot ?? null,
		applied_at: row.applied_at.toISOString(),
		reviewed_at: row.reviewed_at?.toISOString() ?? null,
		review_reason: row.review_reason ?? null,
	};
}

export function GuildPartnerProgramController(app: HonoApp) {
	app.get(
		'/guilds/:guild_id/partner-program',
		RateLimitMiddleware(RateLimitConfigs.PARTNER_PROGRAM_STATUS),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		OpenAPI({
			operationId: 'get_partner_program_overview',
			summary: 'Get Partner program overview for a guild',
			description:
				'Returns the Partner program eligibility checklist with live server metrics and the current application, if any. Requires MANAGE_GUILD permission.',
			responseSchema: PartnerProgramOverviewResponse,
			statusCode: 200,
			security: ['sessionToken', 'bearerToken'],
			tags: ['Partner Program'],
		}),
		async (ctx) => {
			ensurePartnerProgramEnabled();
			const user = ctx.get('user');
			const {guild_id} = ctx.req.valid('param');
			const guildId = createGuildID(guild_id);
			const {checkPermission} = await ctx.get('guildService').getGuildAuthenticated({userId: user.id, guildId});
			await checkPermission(Permissions.MANAGE_GUILD);
			const partnerProgramService = ctx.get('partnerProgramService');
			const overview = await partnerProgramService.getOverview(guildId);
			const application = await partnerProgramService.getApplication(guildId);
			return ctx.json({
				application: application ? mapApplicationRowToResponse(application) : null,
				eligible: overview.eligible,
				checklist: overview.checklist,
				metrics: overview.metrics,
				requirements: overview.requirements,
			});
		},
	);
	app.post(
		'/guilds/:guild_id/partner-program/apply',
		RateLimitMiddleware(RateLimitConfigs.PARTNER_PROGRAM_APPLY),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', PartnerProgramApplicationRequest),
		OpenAPI({
			operationId: 'apply_for_partner_program',
			summary: 'Apply for the Partner program',
			description:
				'Submit a Partner program application for a guild. Only the guild owner can apply, and every checklist requirement must be met.',
			responseSchema: PartnerProgramApplicationResponse,
			statusCode: 200,
			security: ['sessionToken', 'bearerToken'],
			tags: ['Partner Program'],
		}),
		async (ctx) => {
			ensurePartnerProgramEnabled();
			const user = ctx.get('user');
			const {guild_id} = ctx.req.valid('param');
			const guildId = createGuildID(guild_id);
			const data = ctx.req.valid('json');
			const {checkPermission} = await ctx.get('guildService').getGuildAuthenticated({userId: user.id, guildId});
			await checkPermission(Permissions.MANAGE_GUILD);
			const row = await ctx.get('partnerProgramService').apply({
				guildId,
				userId: user.id,
				communityType: data.community_type,
				about: data.about,
				website: data.website,
				socialLinks: data.social_links,
				whyPartner: data.why_partner,
			});
			return ctx.json(mapApplicationRowToResponse(row));
		},
	);
	app.delete(
		'/guilds/:guild_id/partner-program',
		RateLimitMiddleware(RateLimitConfigs.PARTNER_PROGRAM_APPLY),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		OpenAPI({
			operationId: 'withdraw_partner_program_application',
			summary: 'Withdraw a Partner program application',
			description:
				'Withdraw a pending Partner application, or give up Partner status when the application was approved. Requires MANAGE_GUILD permission.',
			responseSchema: null,
			statusCode: 204,
			security: ['sessionToken', 'bearerToken'],
			tags: ['Partner Program'],
		}),
		async (ctx) => {
			ensurePartnerProgramEnabled();
			const user = ctx.get('user');
			const {guild_id} = ctx.req.valid('param');
			const guildId = createGuildID(guild_id);
			const {checkPermission} = await ctx.get('guildService').getGuildAuthenticated({userId: user.id, guildId});
			await checkPermission(Permissions.MANAGE_GUILD);
			await ctx.get('partnerProgramService').withdraw({guildId});
			return ctx.body(null, 204);
		},
	);
}
