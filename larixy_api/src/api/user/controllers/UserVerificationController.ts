// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserVerificationApplicationRow} from '@app/api/database/types/UserVerificationApplicationTypes';
import {ensureVerificationProgramEnabled} from '@app/api/guild/controllers/GuildVerificationController';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {
	UserVerificationApplicationResponse,
	UserVerificationStatusResponse,
	VerificationApplicationRequest,
} from '@larixy/schema/src/domains/verification/VerificationSchemas';

export function mapUserVerificationApplicationToResponse(row: UserVerificationApplicationRow) {
	return {
		user_id: row.user_id.toString(),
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

export function UserVerificationController(app: HonoApp) {
	app.get(
		'/users/@me/verification',
		RateLimitMiddleware(RateLimitConfigs.VERIFICATION_USER_STATUS),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'get_current_user_verification_status',
			summary: 'Get verification status for the current account',
			description:
				'Returns the current account verification application, whether the account is verified, and whether a new application can be submitted.',
			responseSchema: UserVerificationStatusResponse,
			statusCode: 200,
			security: ['sessionToken', 'bearerToken'],
			tags: ['Verification'],
		}),
		async (ctx) => {
			ensureVerificationProgramEnabled();
			const status = await ctx.get('userVerificationService').getStatus(ctx.get('user').id);
			return ctx.json({
				application: status.application ? mapUserVerificationApplicationToResponse(status.application) : null,
				verified: status.verified,
				can_apply: status.canApply,
				reapply_available_at: status.reapplyAvailableAt?.toISOString() ?? null,
				requirements: status.requirements,
			});
		},
	);
	app.post(
		'/users/@me/verification/apply',
		RateLimitMiddleware(RateLimitConfigs.VERIFICATION_USER_APPLY),
		LoginRequired,
		DefaultUserOnly,
		Validator('json', VerificationApplicationRequest),
		OpenAPI({
			operationId: 'apply_for_user_verification',
			summary: 'Apply for account verification',
			description: 'Submit a verification application for the authenticated account.',
			responseSchema: UserVerificationApplicationResponse,
			statusCode: 200,
			security: ['sessionToken', 'bearerToken'],
			tags: ['Verification'],
		}),
		async (ctx) => {
			ensureVerificationProgramEnabled();
			const data = ctx.req.valid('json');
			const row = await ctx.get('userVerificationService').apply({
				userId: ctx.get('user').id,
				data: {
					entityType: data.entity_type,
					entityName: data.entity_name,
					about: data.about,
					audience: data.audience,
					website: data.website,
					socialLinks: data.social_links,
				},
			});
			return ctx.json(mapUserVerificationApplicationToResponse(row));
		},
	);
	app.delete(
		'/users/@me/verification',
		RateLimitMiddleware(RateLimitConfigs.VERIFICATION_USER_APPLY),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'withdraw_user_verification_application',
			summary: 'Withdraw an account verification application',
			description:
				'Withdraw a pending verification application. Reviewed applications and the VERIFIED flag can only be changed by an administrator.',
			responseSchema: null,
			statusCode: 204,
			security: ['sessionToken', 'bearerToken'],
			tags: ['Verification'],
		}),
		async (ctx) => {
			ensureVerificationProgramEnabled();
			await ctx.get('userVerificationService').withdraw({userId: ctx.get('user').id});
			return ctx.body(null, 204);
		},
	);
}
