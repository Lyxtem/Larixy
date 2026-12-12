// SPDX-License-Identifier: AGPL-3.0-or-later

import {recordAdminWrite} from '@app/api/admin/AdminAuditRecorder';
import {createUserID} from '@app/api/BrandedTypes';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@larixy/constants/src/AdminACLs';
import {
	AdminCreatorCodeListResponse,
	CreateCreatorCodeRequest,
	CreatorCodeParam,
	CreatorCodeResponse,
	CreatorCodeResponseNullable,
	MarkCreatorCodePaidResponse,
} from '@larixy/schema/src/domains/premium/PremiumSchemas';

/**
 * Admin management for the closed creator-code program. Reuses the
 * gift-code generation ACL: the same operators who issue premium codes
 * approve creators. Payouts are manual; marking paid only records that
 * the pending balance was settled outside the system.
 */
export function CreatorCodesAdminController(app: HonoApp) {
	app.get(
		'/admin/creator-codes',
		RateLimitMiddleware(RateLimitConfigs.ADMIN_CODE_GENERATION),
		requireAdminACL(AdminACLs.GIFT_CODES_GENERATE),
		OpenAPI({
			operationId: 'list_admin_creator_codes',
			summary: 'List creator codes',
			description:
				'Lists every creator code with its owner, commission percent, attributed purchases, available and processing balances and saved PayPal email. Commission becomes available 20 days after each purchase. Requires GIFT_CODES_GENERATE permission.',
			responseSchema: AdminCreatorCodeListResponse,
			statusCode: 200,
			security: 'adminApiKey',
			tags: 'Admin',
		}),
		async (ctx) => {
			const codes = await ctx.get('creatorCodeService').listAllForAdmin();
			return ctx.json({
				codes: codes.map((entry) => ({
					code: entry.code,
					owner_user_id: entry.owner_user_id,
					commission_percent: entry.commission_percent,
					active: entry.active,
					attributed_purchases: entry.summary.attributed_purchases,
					pending_cents: entry.summary.pending_cents,
					paid_cents: entry.summary.paid_cents,
					total_cents: entry.summary.total_cents,
					available_cents: entry.summary.available_cents,
					processing_cents: entry.summary.processing_cents,
					next_available_at: entry.summary.next_available_at,
					payout_eligible: entry.summary.payout_eligible,
					payout_method: entry.payout_method?.method ?? null,
					paypal_email: entry.payout_method?.paypal_email ?? null,
				})),
			});
		},
	);
	app.post(
		'/admin/creator-codes',
		RateLimitMiddleware(RateLimitConfigs.ADMIN_CODE_GENERATION),
		requireAdminACL(AdminACLs.GIFT_CODES_GENERATE),
		Validator('json', CreateCreatorCodeRequest),
		OpenAPI({
			operationId: 'create_admin_creator_code',
			summary: 'Create or update a creator code',
			description:
				'Creates a creator code for an approved creator account, or updates its owner and commission percent. Requires GIFT_CODES_GENERATE permission.',
			responseSchema: CreatorCodeResponse,
			statusCode: 200,
			security: 'adminApiKey',
			tags: 'Admin',
		}),
		async (ctx) => {
			const {code, owner_user_id, commission_percent} = ctx.req.valid('json');
			const row = await ctx.get('creatorCodeService').createCode({
				code,
				ownerUserId: createUserID(BigInt(owner_user_id)),
				commissionPercent: commission_percent,
			});
			await recordAdminWrite(ctx, {
				targetType: 'creator_code',
				targetId: row.owner_user_id,
				action: 'create_creator_code',
				metadata: {code: row.code, commission_percent: row.commission_percent.toString()},
			});
			return ctx.json({
				code: row.code,
				owner_user_id: row.owner_user_id.toString(),
				commission_percent: row.commission_percent,
				active: row.active,
			});
		},
	);
	app.post(
		'/admin/creator-codes/:code/deactivate',
		RateLimitMiddleware(RateLimitConfigs.ADMIN_CODE_GENERATION),
		requireAdminACL(AdminACLs.GIFT_CODES_GENERATE),
		Validator('param', CreatorCodeParam),
		OpenAPI({
			operationId: 'deactivate_admin_creator_code',
			summary: 'Deactivate a creator code',
			description: 'Stops a creator code from attributing new purchases. Requires GIFT_CODES_GENERATE permission.',
			responseSchema: CreatorCodeResponseNullable,
			statusCode: 200,
			security: 'adminApiKey',
			tags: 'Admin',
		}),
		async (ctx) => {
			const row = await ctx.get('creatorCodeService').setCodeActive(ctx.req.valid('param').code, false);
			if (!row) {
				return ctx.json(null);
			}
			await recordAdminWrite(ctx, {
				targetType: 'creator_code',
				targetId: row.owner_user_id,
				action: 'deactivate_creator_code',
				metadata: {code: row.code},
			});
			return ctx.json({
				code: row.code,
				owner_user_id: row.owner_user_id.toString(),
				commission_percent: row.commission_percent,
				active: row.active,
			});
		},
	);
	app.post(
		'/admin/creator-codes/:code/mark-paid',
		RateLimitMiddleware(RateLimitConfigs.ADMIN_CODE_GENERATION),
		requireAdminACL(AdminACLs.GIFT_CODES_GENERATE),
		Validator('param', CreatorCodeParam),
		OpenAPI({
			operationId: 'mark_admin_creator_code_paid',
			summary: 'Mark creator commissions paid',
			description:
				'Marks every pending commission of a creator code as paid after a manual payout. Requires GIFT_CODES_GENERATE permission.',
			responseSchema: MarkCreatorCodePaidResponse,
			statusCode: 200,
			security: 'adminApiKey',
			tags: 'Admin',
		}),
		async (ctx) => {
			const marked = await ctx.get('creatorCodeService').markPendingPaid(ctx.req.valid('param').code);
			await recordAdminWrite(ctx, {
				targetType: 'creator_code',
				targetId: BigInt(0),
				action: 'mark_creator_code_paid',
				metadata: {code: ctx.req.valid('param').code, marked_paid: marked.toString()},
			});
			return ctx.json({marked_paid: marked});
		},
	);
}
